// Incremental parser for an OpenAI-compatible chat-completions stream
// (server-sent events). Feed it raw text chunks; it returns the text deltas
// found in complete lines and keeps any partial line for the next chunk.
export function createChatStreamParser() {
  let buffer = "";
  let done = false;

  const parseLine = (line: string): string => {
    if (done) return "";
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return "";
    const data = trimmed.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      return "";
    }
    try {
      const json = JSON.parse(data) as {
        choices?: { delta?: { content?: unknown } }[];
      };
      const content = json.choices?.[0]?.delta?.content;
      return typeof content === "string" ? content : "";
    } catch {
      return "";
    }
  };

  return {
    push(chunk: string): string {
      if (done) return "";
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      let out = "";
      for (const line of lines) out += parseLine(line);
      return out;
    },
    flush(): string {
      const rest = buffer;
      buffer = "";
      return done ? "" : parseLine(rest);
    },
    get done() {
      return done;
    },
  };
}
