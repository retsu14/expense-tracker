"use client";

import {
  Brain,
  Check,
  Cloud,
  Download,
  HardDrive,
  Loader2,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { useMounted } from "@/lib/use-mounted";
import { cn } from "@/lib/utils";
import {
  findWebllm,
  formatBytes,
  friendlyProgress,
  LEGACY_WEBLLM,
  recommendedWebllm,
  SPEED_LABEL,
  type Speed,
  WEBLLM_MODELS,
  type WebllmModel,
  webllmId,
  webllmVariants,
} from "@/modules/assistant/domain/models";
import {
  cancelLoad,
  isModelCached,
  keepOnDevice,
  LoadCancelled,
  type LoadProgress,
  loadModel,
  removeModel,
  storageInfo,
  webgpuStatus,
} from "@/modules/assistant/infrastructure/webllm";
import { useAssistantStore } from "@/stores/assistant-store";

function ModelRow({
  title,
  meta,
  note,
  speed,
  recommended,
  active,
  children,
}: {
  title: string;
  meta: string;
  note?: string;
  speed?: Speed;
  recommended?: boolean | undefined;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto] sm:items-center",
        active ? "border-accent bg-surface-2" : "border-border",
      )}
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {title}
          {recommended && (
            <span className="rounded-full bg-pig/20 px-2 py-0.5 text-caption text-fg">
              Recommended
            </span>
          )}
          {speed && <span className="text-caption text-fg-muted">{SPEED_LABEL[speed]}</span>}
        </p>
        <p className="text-caption text-fg-muted tabular">{meta}</p>
        {note && <p className="text-body-sm text-fg-muted">{note}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </li>
  );
}

function ConfirmRemove({ onConfirm, label }: { onConfirm: () => void; label: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => {
      setArmed(false);
    }, 4000);
    return () => {
      clearTimeout(t);
    };
  }, [armed]);
  return (
    <Button
      variant={armed ? "destructive" : "ghost"}
      size={armed ? "sm" : "icon"}
      aria-label={armed ? `Confirm remove ${label}` : `Remove ${label}`}
      onClick={() => {
        if (armed) onConfirm();
        else setArmed(true);
      }}
    >
      {armed ? "Remove?" : <Trash2 aria-hidden />}
    </Button>
  );
}

function Progress({
  value,
  text,
  onCancel,
}: {
  value: number;
  text: string;
  onCancel: () => void;
}) {
  return (
    <div className="grid w-full gap-1.5 sm:w-56">
      <div className="flex items-center gap-2">
        <ProgressBar value={value * 100} status="goal" label="Download progress" />
        <Button variant="ghost" size="icon" aria-label="Cancel download" onClick={onCancel}>
          <X aria-hidden />
        </Button>
      </div>
      <p className="line-clamp-2 text-caption text-fg-muted" aria-live="polite">
        {text}
      </p>
    </div>
  );
}

type Device = { isPhone: boolean; isIOS: boolean; standalone: boolean; memory: number | null };

function detectDevice(): Device {
  const ua = navigator.userAgent;
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  return {
    isPhone: isIOS || /Android|Mobile/i.test(ua),
    isIOS,
    standalone: matchMedia("(display-mode: standalone)").matches,
    memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
  };
}

function StorageNote({ device, refresh }: { device: Device; refresh: number }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>>>(null);
  useEffect(() => {
    let live = true;
    void storageInfo().then((i) => {
      if (live) setInfo(i);
    });
    return () => {
      live = false;
    };
  }, [refresh]);
  return (
    <div className="grid gap-1 rounded-md bg-surface-2 p-3 text-caption text-fg-muted">
      <p className="flex flex-wrap items-center gap-1.5 font-medium text-fg">
        <HardDrive className="size-3.5" aria-hidden />
        Saved on this {device.isPhone ? "phone" : "device"} only
        {info && info.used > 0 && (
          <span className="font-normal text-fg-muted">· {formatBytes(info.used)} used</span>
        )}
      </p>
      <p>
        {info?.persisted
          ? "Protected from automatic cleanup."
          : "Your browser may clear it if storage runs low."}{" "}
        Nothing is uploaded.
      </p>
      {device.isIOS && !device.standalone && (
        <p>
          On iPhone, Safari and the Home Screen app keep separate storage. Add Oink to your Home
          Screen first and download there, then open Oink from the Home Screen.
        </p>
      )}
    </div>
  );
}

function WebllmPanel({ cloudAvailable }: { cloudAvailable: boolean }) {
  const active = useAssistantStore((s) => s.webllmModel);
  const update = useAssistantStore((s) => s.update);
  const [gpu, setGpu] = useState<"checking" | "ok" | "unsupported" | "no-adapter">("checking");
  const [f16, setF16] = useState(true);
  const [device, setDevice] = useState<Device | null>(null);
  // base model id -> whichever weight format is on the device (f16 detection can
  // differ between visits, so both formats count as installed)
  const [cached, setCached] = useState<Record<string, string | null>>({});
  const [legacy, setLegacy] = useState<string[]>([]);
  const [busy, setBusy] = useState<{ id: string; p: LoadProgress } | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    void webgpuStatus().then(async (s) => {
      setDevice(detectDevice());
      setGpu(s.state);
      setF16(s.f16);
      const pairs = await Promise.all(
        WEBLLM_MODELS.map(async (m) => {
          for (const id of webllmVariants(m, s.f16)) {
            if (await isModelCached(id)) return [m.id, id] as const;
          }
          return [m.id, null] as const;
        }),
      );
      setCached(Object.fromEntries(pairs));
      const old = await Promise.all(
        LEGACY_WEBLLM.map(async (id) => ((await isModelCached(id)) ? id : null)),
      );
      setLegacy(old.filter((id): id is string => id !== null));
    });
  }, []);

  useEffect(() => {
    if (active && !findWebllm(active)) update({ webllmModel: null });
  }, [active, update]);

  const install = async (m: WebllmModel, id: string) => {
    setBusy({ id, p: { progress: 0, text: "Starting download…" } });
    await keepOnDevice();
    try {
      await loadModel(id, (p) => {
        setBusy({ id, p });
      });
      setCached((c) => ({ ...c, [m.id]: id }));
      update({ webllmModel: id });
      toast.success("Ready! 🧠🐷", { description: "Saved on this device. Works offline." });
    } catch (e) {
      const kept = await isModelCached(id);
      setCached((c) => ({ ...c, [m.id]: kept ? id : null }));
      if (e instanceof LoadCancelled)
        toast("Download paused", { description: "Tap Download to resume." });
      else if (kept)
        toast.error("Downloaded, but it could not start", {
          description: "This device may need a lighter model.",
        });
      else toast.error("Download failed", { description: "Check your connection and try again." });
    } finally {
      setBusy(null);
      setRefresh((r) => r + 1);
    }
  };

  const remove = async (m: WebllmModel, id: string) => {
    await removeModel(id);
    setCached((c) => ({ ...c, [m.id]: null }));
    if (findWebllm(active) === m) update({ webllmModel: null });
    setRefresh((r) => r + 1);
    toast("Model removed", { description: "Storage freed." });
  };

  const clearLegacy = async () => {
    await Promise.all(legacy.map((id) => removeModel(id).catch(() => undefined)));
    setLegacy([]);
    setRefresh((r) => r + 1);
    toast("Old downloads removed");
  };

  if (gpu === "checking" || !device)
    return (
      <p className="flex items-center gap-2 text-body-sm text-fg-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Checking your device…
      </p>
    );

  const best = recommendedWebllm(device.isPhone, device.memory);
  const models = [...WEBLLM_MODELS].sort((x, y) => Number(y === best) - Number(x === best));

  return (
    <div className="grid gap-3">
      {gpu !== "ok" && (
        <p className="flex gap-2 rounded-md bg-warning/15 p-3 text-body-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            This browser can&apos;t run on-device AI.{" "}
            {cloudAvailable ? (
              <>
                Switch to <strong>Cloud (free)</strong> above.
              </>
            ) : (
              "Try Chrome or Edge on a computer, or a newer phone."
            )}
          </span>
        </p>
      )}
      <StorageNote device={device} refresh={refresh} />
      <ul className="grid gap-2">
        {models.map((m) => {
          const cachedId = cached[m.id] ?? null;
          const id = cachedId ?? webllmId(m, f16);
          const isCached = cachedId !== null;
          const isActive = isCached && findWebllm(active) === m;
          const loadingThis = busy?.id === id;
          return (
            <ModelRow
              key={id}
              title={m.label}
              meta={`~${formatBytes(m.downloadMB * 1e6)} download · ${formatBytes((f16 ? m.vramMB : m.vramF32MB) * 1e6)} memory`}
              note={m.note}
              recommended={m === best}
              active={isActive}
            >
              {loadingThis ? (
                <Progress
                  value={busy.p.progress}
                  text={friendlyProgress(busy.p.text, busy.p.progress)}
                  onCancel={cancelLoad}
                />
              ) : isCached ? (
                <>
                  {isActive ? (
                    <span className="flex items-center gap-1 text-body-sm font-medium">
                      <Check className="size-4 text-income" aria-hidden /> In use
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        update({ webllmModel: id });
                      }}
                    >
                      Use
                    </Button>
                  )}
                  <ConfirmRemove label={m.label} onConfirm={() => void remove(m, id)} />
                </>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={gpu !== "ok" || busy !== null}
                  onClick={() => void install(m, id)}
                >
                  <Download aria-hidden /> Download
                </Button>
              )}
            </ModelRow>
          );
        })}
      </ul>
      {legacy.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => void clearLegacy()}
        >
          <Trash2 aria-hidden /> Remove old downloads
        </Button>
      )}
    </div>
  );
}

function CloudPanel() {
  return (
    <div className="grid gap-2 rounded-md bg-surface-2 p-3 text-body-sm">
      <p className="flex items-center gap-2 font-medium">
        <Cloud className="size-4" aria-hidden /> Free cloud AI · ready, no download
      </p>
      <p className="text-caption text-fg-muted">
        Works on any phone or browser. Your question and a short summary of your money (totals,
        budgets, bills, goals) are sent to the AI provider to get an answer. No passwords or account
        numbers are sent. Pick <strong>This device</strong> to keep everything on your phone.
      </p>
    </div>
  );
}

export function AiSettings({
  pigName,
  cloudAvailable,
}: {
  pigName: string;
  cloudAvailable: boolean;
}) {
  const mounted = useMounted();
  const enabled = useAssistantStore((s) => s.enabled);
  const provider = useAssistantStore((s) => s.provider);
  const update = useAssistantStore((s) => s.update);
  const cloud = cloudAvailable && provider === "cloud";

  useEffect(() => {
    if (mounted && provider === "cloud" && !cloudAvailable) update({ provider: "webllm" });
  }, [mounted, provider, cloudAvailable, update]);

  if (!mounted) return <div className="h-14" aria-hidden />;

  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-md bg-surface-2">
            <Brain className="size-5" aria-hidden />
          </span>
          <div>
            <Label htmlFor="ai-enabled">Smart {pigName}</Label>
            <p className="text-caption font-normal text-fg-muted">
              Optional and free. Runs on your device, or in the cloud.
            </p>
          </div>
        </div>
        <Switch
          id="ai-enabled"
          checked={enabled}
          onCheckedChange={(on) => {
            update({ enabled: on });
          }}
        />
      </div>
      {enabled && (
        <>
          {cloudAvailable && (
            <Segmented
              label="Where the AI runs"
              value={cloud ? "cloud" : "webllm"}
              onChange={(p) => {
                update({ provider: p });
              }}
              options={[
                { value: "webllm", label: "This device" },
                { value: "cloud", label: "Cloud (free)" },
              ]}
            />
          )}
          {cloud ? <CloudPanel /> : <WebllmPanel cloudAvailable={cloudAvailable} />}
        </>
      )}
    </div>
  );
}
