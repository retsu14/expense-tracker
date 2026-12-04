"use client";

import { useCallback, useMemo } from "react";

import { findWebllm } from "@/modules/assistant/domain/models";
import type { AssistantProvider } from "@/modules/assistant/domain/prompts";
import { cloudProvider } from "@/modules/assistant/infrastructure/cloud";
import {
  isModelCached,
  isModelLoaded,
  loadModel,
  webllmProvider,
} from "@/modules/assistant/infrastructure/webllm";
import { useMounted } from "@/lib/use-mounted";
import { useAiLoading, useAssistantStore } from "@/stores/assistant-store";

export function useAssistant() {
  const mounted = useMounted();
  const enabled = useAssistantStore((s) => s.enabled);
  const kind = useAssistantStore((s) => s.provider);
  const webllmModel = useAssistantStore((s) => s.webllmModel);
  const loading = useAiLoading((s) => s.loading);
  const setLoading = useAiLoading((s) => s.setLoading);

  const cloud = kind === "cloud";
  const model = cloud ? null : webllmModel;
  const ready = mounted && enabled && (cloud || findWebllm(model) !== undefined);

  const provider = useMemo<AssistantProvider | null>(() => {
    if (!ready) return null;
    if (cloud) return cloudProvider();
    if (!model) return null;
    const inner = webllmProvider(model, (p) => {
      setLoading(p.progress >= 1 ? null : p);
    });
    return {
      generate: (messages, opts) =>
        inner.generate(messages, opts).finally(() => {
          setLoading(null);
        }),
    };
  }, [ready, cloud, model, setLoading]);

  const label = cloud ? "Cloud AI" : (findWebllm(model)?.label ?? "Local model");

  // load the model before the first question so replies start sooner
  const warmUp = useCallback(() => {
    if (!ready || cloud || !model) return;
    if (isModelLoaded(model)) return;
    void isModelCached(model).then((cached) => {
      if (!cached) return;
      loadModel(model, (p) => {
        setLoading(p.progress >= 1 ? null : p);
      })
        .catch(() => undefined)
        .finally(() => {
          setLoading(null);
        });
    });
  }, [ready, cloud, model, setLoading]);

  return { mounted, ready, provider, kind, model, label, loading, warmUp };
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
