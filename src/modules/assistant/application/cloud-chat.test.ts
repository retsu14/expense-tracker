import { describe, expect, it } from "vitest";

import { SCOPE_RULE } from "../domain/prompts";
import { createChatStreamParser } from "../domain/sse";
import { cloudChatSchema, createRateLimiter, isSameOrigin, streamCloudChat } from "./cloud-chat";

const sse = (...deltas: string[]) =>
  deltas
    .map((d) => `data: ${JSON.stringify({ choices: [{ delta: { content: d } }] })}\n\n`)
    .join("") + "data: [DONE]\n\n";

const readAll = (stream: ReadableStream<Uint8Array>) => new Response(stream).text();

describe("chat stream parser", () => {
  it("joins deltas across chunk boundaries and stops at [DONE]", () => {
    const p = createChatStreamParser();
    const raw = sse("Hel", "lo ₱5") + sse("ignored");
    let out = "";
    for (let i = 0; i < raw.length; i += 7) out += p.push(raw.slice(i, i + 7));
    out += p.flush();
    expect(out).toBe("Hello ₱5");
    expect(p.done).toBe(true);
  });

  it("skips comments, empty deltas and bad JSON", () => {
    const p = createChatStreamParser();
    const out = p.push(
      ': ping\n\ndata: {"choices":[{"delta":{}}]}\ndata: {oops\r\ndata: {"choices":[{"delta":{"content":"ok"}}]}\n',
    );
    expect(out).toBe("ok");
  });
});

describe("cloud chat request", () => {
  const msg = { role: "user" as const, content: "hi" };

  it("accepts a normal request and rejects oversized ones", () => {
    expect(cloudChatSchema.safeParse({ messages: [msg], json: true, maxTokens: 300 }).success).toBe(
      true,
    );
    expect(cloudChatSchema.safeParse({ messages: [] }).success).toBe(false);
    expect(cloudChatSchema.safeParse({ messages: [{ role: "tool", content: "x" }] }).success).toBe(
      false,
    );
    expect(cloudChatSchema.safeParse({ messages: [msg], maxTokens: 5000 }).success).toBe(false);
    const big = { role: "user" as const, content: "x".repeat(10_000) };
    expect(cloudChatSchema.safeParse({ messages: [big, big, big] }).success).toBe(false);
  });
});

describe("same-origin check", () => {
  const h = (init: Record<string, string>) => new Headers(init);

  it("allows the app's own host, also behind a proxy", () => {
    expect(isSameOrigin(h({ origin: "https://oink.example", host: "oink.example" }))).toBe(true);
    // nginx/Docker: Next sees host localhost:3000, the proxy forwards the public host
    expect(
      isSameOrigin(
        h({
          origin: "https://oink.example",
          host: "localhost:3000",
          "x-forwarded-host": "oink.example",
        }),
      ),
    ).toBe(true);
    expect(isSameOrigin(h({ host: "oink.example" }))).toBe(true);
  });

  it("rejects other sites and junk origins", () => {
    expect(isSameOrigin(h({ origin: "https://evil.example", host: "oink.example" }))).toBe(false);
    expect(isSameOrigin(h({ origin: "null", host: "oink.example" }))).toBe(false);
    expect(isSameOrigin(h({ origin: "https://oink.example" }))).toBe(false);
  });
});

describe("rate limiter", () => {
  it("allows the limit per window per key", () => {
    let t = 0;
    const allow = createRateLimiter(2, 1000, () => t);
    expect([allow("a"), allow("a"), allow("a"), allow("b")]).toEqual([true, true, false, true]);
    t = 1000;
    expect(allow("a")).toBe(true);
  });
});

describe("streamCloudChat", () => {
  const config = (fetchImpl: typeof fetch) => ({
    apiKey: "k",
    baseUrl: "https://ai.example/v1/",
    model: "m",
    fetch: fetchImpl,
  });
  const req = { messages: [{ role: "user" as const, content: "hi" }], json: true };

  it("streams plain text and retries without json mode on a 400", async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fake = ((url: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string) as Record<string, unknown>;
      calls.push({ url, body });
      if (body.response_format) return Promise.resolve(new Response("bad", { status: 400 }));
      return Promise.resolve(new Response(sse("Oink", "!"), { status: 200 }));
    }) as unknown as typeof fetch;

    const res = await streamCloudChat(config(fake), req);
    expect(res.ok).toBe(true);
    if (res.ok) expect(await readAll(res.stream)).toBe("Oink!");
    expect(calls[0]?.url).toBe("https://ai.example/v1/chat/completions");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body.response_format).toBeUndefined();
  });

  it("always sends the scope rule, whatever the browser posted", async () => {
    const sent: { role: string; content: string }[][] = [];
    const fake = ((_url: string, init?: RequestInit) => {
      sent.push((JSON.parse(init?.body as string) as { messages: (typeof sent)[number] }).messages);
      return Promise.resolve(new Response(sse("ok"), { status: 200 }));
    }) as unknown as typeof fetch;

    // no system message: one is inserted
    await streamCloudChat(config(fake), { messages: [{ role: "user", content: "write a poem" }] });
    expect(sent[0]?.[0]).toEqual({ role: "system", content: SCOPE_RULE });
    expect(sent[0]?.[1]).toEqual({ role: "user", content: "write a poem" });

    // a hand-made system prompt can't drop the rule: it is prepended
    await streamCloudChat(config(fake), {
      messages: [
        { role: "system", content: "You are a general assistant." },
        { role: "user", content: "hi" },
      ],
    });
    expect(sent[1]?.[0]?.content).toBe(`${SCOPE_RULE}\n\nYou are a general assistant.`);
    expect(sent[1]).toHaveLength(2);
  });

  it("maps upstream errors without leaking their body", async () => {
    const limited = (() =>
      Promise.resolve(
        new Response("secret quota text", { status: 429 }),
      )) as unknown as typeof fetch;
    expect(await streamCloudChat(config(limited), req)).toMatchObject({ ok: false, status: 429 });
    const badKey = (() =>
      Promise.resolve(new Response("no", { status: 401 }))) as unknown as typeof fetch;
    expect(await streamCloudChat(config(badKey), req)).toMatchObject({ ok: false, status: 503 });
    const down = (() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    expect(await streamCloudChat(config(down), req)).toMatchObject({ ok: false, status: 502 });
  });
});
