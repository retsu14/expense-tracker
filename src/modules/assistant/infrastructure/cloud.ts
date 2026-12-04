import type { AssistantProvider, GenerateOptions } from "../domain/prompts";

export const CLOUD_ENDPOINT = "/api/assistant/chat";

async function errorMessage(res: Response) {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // not JSON
  }
  return res.status === 429
    ? "Too many questions, try again in a minute."
    : "Cloud AI is unavailable.";
}

// Free cloud model through our own server route (the API key stays on the server).
export function cloudProvider(): AssistantProvider {
  return {
    async generate(messages, opts: GenerateOptions = {}) {
      const res = await fetch(CLOUD_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages,
          json: Boolean(opts.json),
          temperature: opts.temperature,
          maxTokens: opts.maxTokens,
        }),
        ...(opts.signal ? { signal: opts.signal } : {}),
      });
      if (!res.ok || !res.body) throw new Error(await errorMessage(res));

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let out = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        out += value;
        opts.onText?.(out);
      }
      return out;
    },
  };
}
