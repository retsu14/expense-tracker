import { z } from "zod";

import { SCOPE_RULE } from "../domain/prompts";
import { createChatStreamParser } from "../domain/sse";

const message = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().max(12_000),
});

export const cloudChatSchema = z.object({
  messages: z
    .array(message)
    .min(1)
    .max(16)
    .refine((list) => list.reduce((n, m) => n + m.content.length, 0) <= 24_000, {
      message: "Conversation is too long",
    }),
  json: z.boolean().optional(),
  temperature: z.number().min(0).max(1.5).optional(),
  maxTokens: z.number().int().min(16).max(800).optional(),
});

export type CloudChatRequest = z.infer<typeof cloudChatSchema>;

export type CloudConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetch: typeof fetch;
};

export type CloudChatResult =
  { ok: true; stream: ReadableStream<Uint8Array> } | { ok: false; status: number; error: string };

/**
 * Cross-site guard for the chat route. Compares the Origin's host with the host the browser
 * actually reached (x-forwarded-host first, like Next's server-action check). request.url is
 * not used: behind a proxy it can be the internal address (http://localhost:3000).
 */
export function isSameOrigin(headers: Headers) {
  const origin = headers.get("origin");
  if (!origin) return true; // no Origin header: not a cross-site browser request
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0]?.trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false; // "null" or garbage
  }
}

// Fixed-window counter per key. In memory, so each server instance counts on
// its own; good enough to stop one account from burning the free quota.
export function createRateLimiter(limit: number, windowMs: number, now = () => Date.now()) {
  const hits = new Map<string, { start: number; count: number }>();
  return (key: string) => {
    const t = now();
    const entry = hits.get(key);
    if (!entry || t - entry.start >= windowMs) {
      hits.set(key, { start: t, count: 1 });
      if (hits.size > 5_000) {
        for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
      }
      return true;
    }
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  };
}

/**
 * The browser builds the prompts, so the server adds the scope rule itself: the free cloud key
 * can't be used as a general chatbot, even with a hand-made request.
 */
export function withScopeGuard(messages: CloudChatRequest["messages"]) {
  const [first, ...rest] = messages;
  if (first?.role === "system") {
    return [{ role: "system" as const, content: `${SCOPE_RULE}\n\n${first.content}` }, ...rest];
  }
  return [{ role: "system" as const, content: SCOPE_RULE }, ...messages];
}

function upstreamError(status: number): CloudChatResult {
  if (status === 429)
    return {
      ok: false,
      status: 429,
      error: "The free AI is busy right now. Try again in a minute.",
    };
  if (status === 401 || status === 403)
    return { ok: false, status: 503, error: "Cloud AI isn't set up correctly." };
  return { ok: false, status: 502, error: "Cloud AI is unavailable right now." };
}

export async function streamCloudChat(
  config: CloudConfig,
  req: CloudChatRequest,
  signal?: AbortSignal,
): Promise<CloudChatResult> {
  const call = (json: boolean) =>
    config.fetch(`${config.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: withScopeGuard(req.messages),
        stream: true,
        temperature: req.temperature ?? 0.6,
        max_tokens: req.maxTokens ?? 512,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
      ...(signal ? { signal } : {}),
    });

  let res: Response;
  try {
    res = await call(req.json === true);
    // some providers reject response_format; retry once as plain text
    if (res.status === 400 && req.json === true) res = await call(false);
  } catch {
    if (signal?.aborted) return { ok: false, status: 499, error: "Cancelled" };
    return { ok: false, status: 502, error: "Cloud AI is unavailable right now." };
  }
  if (!res.ok || !res.body) return upstreamError(res.status);

  const parser = createChatStreamParser();
  const encoder = new TextEncoder();
  const stream = res.body.pipeThrough(new TextDecoderStream()).pipeThrough(
    new TransformStream<string, Uint8Array>({
      transform(chunk, controller) {
        const text = parser.push(chunk);
        if (text) controller.enqueue(encoder.encode(text));
      },
      flush(controller) {
        const text = parser.flush();
        if (text) controller.enqueue(encoder.encode(text));
      },
    }),
  );
  return { ok: true, stream };
}
