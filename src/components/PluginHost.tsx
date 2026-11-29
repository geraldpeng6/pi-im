import { RiPlugLine } from "@remixicon/react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Button } from "@/components/base/buttons/button";
import { Spinner } from "@/components/base/spinner/spinner";
import { cx } from "@/utils/cx";
import { callPluginTool } from "@app/lib/plugin";
import type { PluginLayout, PluginSummary } from "@app/lib/plugin";

export interface PluginHostLabels {
  close: string;
  loading: string;
  error: string;
  retry: string;
}

export interface PluginHostProps {
  plugin: PluginSummary;
  lang: "en" | "zh";
  theme: "light" | "dark";
  labels: PluginHostLabels;
  onClose: () => void;
  /** The plugin wants text placed in the composer. */
  onSay: (text: string) => void;
  onLayout?: (layout: PluginLayout) => void;
}

type PluginMessage =
  | { type: "ready" }
  | { type: "call"; callId: string; tool: string; args: Record<string, unknown> }
  | { type: "result"; callId: string }
  | { type: "layout"; layout: PluginLayout }
  | { type: "say"; text: string }
  | { type: "close" };

function parseMessage(data: unknown): PluginMessage | undefined {
  if (!data || typeof data !== "object" || !("source" in data) || data.source !== "pi-im-plugin") return undefined;
  if (!("type" in data)) return undefined;
  switch (data.type) {
    case "ready":
    case "close":
      return { type: data.type };
    case "call":
      if (!("callId" in data) || typeof data.callId !== "string" || !("tool" in data) || typeof data.tool !== "string") return undefined;
      return {
        type: "call",
        callId: data.callId,
        tool: data.tool,
        args: "args" in data && data.args && typeof data.args === "object" && !Array.isArray(data.args) ? (data.args as Record<string, unknown>) : {},
      };
    case "layout":
      return "layout" in data && (data.layout === "sheet" || data.layout === "page") ? { type: "layout", layout: data.layout } : undefined;
    case "say":
      return "text" in data && typeof data.text === "string" ? { type: "say", text: data.text } : undefined;
    default:
      return undefined;
  }
}

function useDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const query = matchMedia("(min-width: 768px)");
    const update = () => setDesktop(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return desktop;
}

/**
 * Sandboxed plugin panel. `sheet` is a right drawer on desktop and a bottom
 * sheet on phones; `page` is a full overlay. Mount it whenever a plugin is
 * open and unmount it to close; Escape and the close button call `onClose`.
 */
export function PluginHost({ plugin, lang, theme, labels, onClose, onSay, onLayout }: PluginHostProps) {
  const desktop = useDesktop();
  const reduce = useReducedMotion();
  const frame = useRef<HTMLIFrameElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState<PluginLayout>(plugin.layout);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => setLayout(plugin.layout), [plugin.id, plugin.layout]);

  const post = useCallback(
    (message: Record<string, unknown>) => {
      frame.current?.contentWindow?.postMessage({ source: "pi-im", ...message }, "*");
    },
    [],
  );

  const context = useCallback(() => post({ type: "context", lang, theme }), [post, lang, theme]);

  useEffect(() => {
    context();
  }, [context]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(() => setFailed(true), plugin.external ? 60_000 : 12_000);
    return () => clearTimeout(timer);
  }, [loaded, nonce, plugin.external]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = parseMessage(event.data);
      if (!message) return;
      switch (message.type) {
        case "ready":
          context();
          break;
        case "close":
          onClose();
          break;
        case "say":
          if (message.text.trim()) onSay(message.text);
          break;
        case "layout":
          setLayout(message.layout);
          onLayout?.(message.layout);
          break;
        case "call": {
          const target = frame.current?.contentWindow;
          void callPluginTool(plugin.id, message.tool, message.args, lang).then((reply) => {
            target?.postMessage({ source: "pi-im", type: "result", callId: message.callId, ok: reply.ok, result: reply }, "*");
          });
          break;
        }
        default:
          break;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [context, lang, onClose, onSay, onLayout, plugin.id]);

  const retry = () => {
    setFailed(false);
    setLoaded(false);
    setNonce((value) => value + 1);
  };

  const title = plugin.name[lang] || plugin.name.en;
  const sheet = layout === "sheet";
  const slide = reduce ? { opacity: 0 } : sheet ? (desktop ? { x: 32, opacity: 0.6 } : { y: 48, opacity: 0.6 }) : { opacity: 0, scale: 0.985 };

  return (
    <div
      className={cx("fixed inset-0 z-100 flex bg-black/40 backdrop-blur-[2px]", sheet ? "items-end md:justify-end" : "items-center justify-center md:p-3")}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={slide}
        animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
        transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
        className={cx(
          "relative flex flex-col overflow-hidden border-border-button-default bg-background-primary-default shadow-2xl",
          sheet
            ? "h-[85dvh] w-full rounded-t-3xl border-t md:me-3 md:my-3 md:h-[calc(100dvh-1.5rem)] md:w-[440px] md:max-w-[92vw] md:rounded-3xl md:border"
            : "h-full w-full border-0 md:h-[calc(100dvh-1.5rem)] md:max-w-4xl md:rounded-3xl md:border",
        )}
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-border-button-default ps-4 pe-2 py-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-background-secondary-default text-text-secondary">
            <RiPlugLine className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-title-3-semibold text-text-primary">{title}</h2>
            <p className="truncate text-caption-2-regular text-text-tertiary">{plugin.description[lang] || plugin.description.en}</p>
          </div>
          <CloseButton ref={closeRef} size="md" aria-label={labels.close} onClick={onClose} />
        </header>

        <div className="relative flex-1">
          <iframe
            key={nonce}
            ref={frame}
            title={title}
            src={plugin.uiUrl}
            sandbox={plugin.external ? "allow-scripts allow-same-origin allow-forms allow-popups" : "allow-scripts allow-forms allow-popups"}
            referrerPolicy="no-referrer"
            onLoad={() => {
              setLoaded(true);
              setFailed(false);
              context();
            }}
            onError={() => setFailed(true)}
            className="size-full border-0 bg-transparent"
          />

          {!loaded && !failed ? (
            <div className="absolute inset-0 grid place-items-center gap-2 bg-background-primary-default">
              <div className="flex flex-col items-center gap-2 text-text-tertiary">
                <Spinner />
                <span className="text-caption-1-regular">{labels.loading}</span>
              </div>
            </div>
          ) : null}

          {failed ? (
            <div className="absolute inset-0 grid place-items-center bg-background-primary-default p-6">
              <div className="flex max-w-xs flex-col items-center gap-3 text-center">
                <p className="text-body-2-regular text-text-secondary">{labels.error}</p>
                <Button size="small" color="secondary" onClick={retry}>
                  {labels.retry}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </motion.div>
    </div>
  );
}
