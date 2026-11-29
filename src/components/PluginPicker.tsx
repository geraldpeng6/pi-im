import { RiPlugLine } from "@remixicon/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Spinner } from "@/components/base/spinner/spinner";
import { fetchPlugins } from "@app/lib/plugin";
import type { PluginSummary } from "@app/lib/plugin";

export interface PluginPickerLabels {
  title: string;
  close: string;
  empty: string;
  error: string;
  retry: string;
  open: string;
}

export interface PluginPickerProps {
  open: boolean;
  lang: "en" | "zh";
  labels: PluginPickerLabels;
  onClose: () => void;
  onOpen: (plugin: PluginSummary) => void;
}

/** A plain launcher list for `GET /v1/plugins`; the chat can also open panels from tool results. */
export function PluginPicker({ open, lang, labels, onClose, onOpen }: PluginPickerProps) {
  const [plugins, setPlugins] = useState<PluginSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFailed(false);
    fetchPlugins()
      .then((list) => {
        if (live) setPlugins(list.plugins);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [open, nonce]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px]" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={labels.title} className="flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-2xl">
        <header className="flex items-center gap-2 border-b border-border-button-default py-2 pe-2 ps-4">
          <RiPlugLine className="size-4 text-text-tertiary" />
          <h2 className="flex-1 text-title-3-semibold text-text-primary">{labels.title}</h2>
          <CloseButton size="md" aria-label={labels.close} onClick={onClose} />
        </header>
        <div className="min-h-24 overflow-y-auto p-2">
          {failed ? (
            <div className="flex flex-col items-center gap-2 p-4 text-center">
              <p className="text-body-2-regular text-text-secondary">{labels.error}</p>
              <Button size="small" color="secondary" onClick={() => setNonce((value) => value + 1)}>
                {labels.retry}
              </Button>
            </div>
          ) : !plugins ? (
            <div className="grid place-items-center p-6">
              <Spinner />
            </div>
          ) : plugins.length === 0 ? (
            <p className="p-4 text-center text-body-2-regular text-text-tertiary">{labels.empty}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {plugins.map((plugin) => (
                <li key={plugin.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(plugin)}
                    className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-start transition-colors hover:bg-background-secondary-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-background-secondary-default text-text-secondary">
                      <RiPlugLine className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-2-medium text-text-primary">{plugin.name[lang] || plugin.name.en}</span>
                      <span className="block text-caption-1-regular text-text-tertiary">{plugin.description[lang] || plugin.description.en}</span>
                    </span>
                    <span className="mt-0.5 shrink-0 text-caption-1-medium text-text-tertiary">{labels.open}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
