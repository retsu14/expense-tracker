"use client";

import { ArrowUp, Brain, Eraser, Square } from "lucide-react";
import Link from "next/link";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Pig } from "@/components/pig/pig";
import { PigWithBubble } from "@/components/pig/pig-with-bubble";
import { PigMark } from "@/components/pig/pig-mark";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  chatSystemPrompt,
  chatWindow,
  isClearlyOffTopic,
  OFF_TOPIC_REPLY,
  scopedQuestion,
} from "@/modules/assistant/domain/prompts";
import { ruleTips, snapshotToText } from "@/modules/assistant/domain/snapshot";
import { cn } from "@/lib/utils";
import { useAssistantStore, type StoredMessage } from "@/stores/assistant-store";

import { BrainLoading, getSnapshot, RichText, TipsList, useSnapshot } from "./shared";
import { isAbort, useAssistant } from "./use-assistant";

const SUGGESTIONS = [
  "How am I doing?",
  "Where can I cut back?",
  "Can I afford ₱2,000?",
  "Am I on track?",
  "Bills coming up?",
];

// The page's real bottom: the sticky composer then sits in its own spot under the last
// message instead of covering it (scrollIntoView on the list end put it under the composer).
const scrollToEnd = () => {
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
};

function Dots() {
  return (
    <span className="flex gap-1 py-2" aria-label="Thinking">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 animate-bounce rounded-full bg-fg-muted"
          style={{ animationDelay: `${String(i * 150)}ms` }}
        />
      ))}
    </span>
  );
}

function PigBubble({ text, error }: { text: string; error?: boolean | undefined }) {
  return (
    <div className="flex max-w-[90%] gap-2">
      <PigMark className="mt-1 size-7 shrink-0" />
      <div
        className={cn(
          "min-w-0 rounded-xl rounded-tl-sm border border-border bg-surface px-4 py-2.5",
          error && "border-expense/40 text-fg-muted",
        )}
      >
        {text ? <RichText text={text} /> : <Dots />}
      </div>
    </div>
  );
}

const MessageList = memo(function MessageList({ messages }: { messages: StoredMessage[] }) {
  return messages.map((m) =>
    m.role === "user" ? (
      <div
        key={m.id}
        className="max-w-[85%] justify-self-end rounded-xl rounded-br-sm bg-accent px-4 py-2.5 whitespace-pre-wrap text-accent-fg"
      >
        {m.content}
      </div>
    ) : (
      <PigBubble key={m.id} text={m.content} error={m.error} />
    ),
  );
});

function Suggestions({ compact, onPick }: { compact: boolean; onPick: (s: string) => void }) {
  return (
    <div
      className={cn(
        "flex gap-2",
        compact
          ? "-mx-1 no-scrollbar overflow-x-auto fade-x px-1 pr-8 md:mx-0 md:flex-wrap md:overflow-visible md:mask-none md:px-0"
          : "flex-wrap justify-center",
      )}
    >
      {SUGGESTIONS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => {
            onPick(s);
          }}
          className="shrink-0 cursor-pointer rounded-full border border-border bg-surface px-3 py-1.5 text-body-sm whitespace-nowrap transition-colors duration-120 hover:bg-surface-2"
        >
          {s}
        </button>
      ))}
    </div>
  );
}

export function AssistantChat({ userId, pigName }: { userId: string; pigName: string }) {
  const { mounted, ready, provider, kind, label, loading, warmUp } = useAssistant();
  const messages = useAssistantStore((s) => s.messages);
  const { ensureOwner, push, clearChat } = useAssistantStore.getState();
  const { snapshot, error } = useSnapshot();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  // follow new text only while the reader is already at the bottom, so the
  // page doesn't yank away from what they're reading or typing
  const stick = useRef(true);

  useEffect(() => {
    ensureOwner(userId);
  }, [ensureOwner, userId]);

  useEffect(() => {
    warmUp();
  }, [warmUp]);

  useEffect(() => {
    const onScroll = () => {
      const root = document.documentElement;
      stick.current = window.innerHeight + window.scrollY >= root.scrollHeight - 160;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (stick.current) scrollToEnd();
  }, [messages, stream]);

  // The chat only renders once mounted and the AI is ready (a skeleton or setup card comes
  // first), and the saved messages don't change then, so the effect above can't catch it.
  // Open at the newest message whenever the chat appears; again next frame, after layout.
  const shown = mounted && ready && provider !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    stick.current = true;
    scrollToEnd();
    const frame = requestAnimationFrame(scrollToEnd);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [shown]);

  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );

  if (!mounted) return <Skeleton className="h-96 w-full" />;

  if (!ready || !provider)
    return (
      <div className="grid max-w-2xl gap-4">
        <Card className="flex flex-col items-center gap-3 text-center">
          <div className="h-32 pt-2">
            <Pig size={110} mood="sleeping" interactive={false} name={pigName} />
          </div>
          <h2 className="text-h3">Give {pigName} a brain</h2>
          <p className="max-w-md text-body-sm text-fg-muted">
            Turn on AI to chat about your money. It&apos;s free, on your device or in the cloud.
          </p>
          <Button asChild>
            <Link href="/settings#ai">
              <Brain aria-hidden /> Set up AI
            </Link>
          </Button>
        </Card>
        <Card>
          <h2 className="mb-3 text-h3">Tips from {pigName}</h2>
          {snapshot ? (
            <TipsList tips={ruleTips(snapshot)} />
          ) : error ? (
            <p className="text-body-sm text-fg-muted">Couldn&apos;t load tips. Try again later.</p>
          ) : (
            <Skeleton className="h-24 w-full" />
          )}
        </Card>
      </div>
    );

  const send = async (text: string) => {
    const question = text.trim().slice(0, 500);
    if (!question || busy) return;
    setInput("");
    stick.current = true;
    if (isClearlyOffTopic(question)) {
      // obvious non-money request: answer at once, no model call
      push({ id: crypto.randomUUID(), role: "user", content: question });
      push({ id: crypto.randomUUID(), role: "assistant", content: OFF_TOPIC_REPLY });
      return;
    }
    setBusy(true);
    setStream("");
    const history = chatWindow(
      useAssistantStore
        .getState()
        .messages.filter((m) => !m.error && m.content && m.content !== "(stopped)")
        .map((m) => ({ role: m.role, content: m.content })),
    );
    push({ id: crypto.randomUUID(), role: "user", content: question });
    const ctrl = new AbortController();
    abort.current = ctrl;
    let latest = "";
    let frame = 0;
    try {
      const snap = snapshot ?? (await getSnapshot());
      const out = await provider.generate(
        [
          { role: "system", content: chatSystemPrompt(pigName, snapshotToText(snap)) },
          ...history,
          { role: "user", content: scopedQuestion(question) },
        ],
        {
          signal: ctrl.signal,
          maxTokens: 300,
          onText: (full) => {
            latest = full;
            frame ||= requestAnimationFrame(() => {
              frame = 0;
              setStream(latest);
            });
          },
        },
      );
      push({ id: crypto.randomUUID(), role: "assistant", content: out.trim() ? out : "(stopped)" });
    } catch (e) {
      push({
        id: crypto.randomUUID(),
        role: "assistant",
        ...(isAbort(e) || ctrl.signal.aborted
          ? { content: latest.trim() ? latest : "(stopped)" }
          : {
              error: true,
              content: `Oops, my brain hiccuped. ${e instanceof Error ? e.message.slice(0, 160) : ""}`,
            }),
      });
    } finally {
      cancelAnimationFrame(frame);
      setStream(null);
      setBusy(false);
      abort.current = null;
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-caption text-fg-muted">
          Using {label} · {kind === "cloud" ? "free cloud AI" : "private, on your device"}
        </p>
        {messages.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              clearChat();
            }}
          >
            <Eraser aria-hidden /> Clear chat
          </Button>
        )}
      </div>

      {loading && <BrainLoading progress={loading.progress} text={loading.text} />}

      <div className="grid gap-4" aria-live="polite" aria-busy={busy}>
        {messages.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <PigWithBubble size={110} mood="happy" name={pigName} />
            <h2 className="text-h3">Ask me about your money</h2>
          </div>
        ) : (
          <MessageList messages={messages} />
        )}
        {stream !== null && <PigBubble text={stream} />}
      </div>

      {!busy && <Suggestions compact={messages.length > 0} onPick={(s) => void send(s)} />}

      <form
        className="sticky bottom-24 flex items-end gap-2 rounded-xl border border-border bg-surface p-2 shadow-sm md:bottom-4 typing:bottom-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <label htmlFor="ask" className="sr-only">
          Ask {pigName}
        </label>
        <textarea
          id="ask"
          rows={1}
          value={input}
          maxLength={500}
          placeholder={`Ask ${pigName}…`}
          onChange={(e) => {
            setInput(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(input);
            }
          }}
          className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 text-body outline-none placeholder:text-fg-muted"
        />
        {busy ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label="Stop"
            onClick={() => abort.current?.abort()}
          >
            <Square aria-hidden />
          </Button>
        ) : (
          <Button type="submit" size="icon" aria-label="Send" disabled={!input.trim()}>
            <ArrowUp aria-hidden />
          </Button>
        )}
      </form>
    </div>
  );
}
