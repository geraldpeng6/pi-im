import { useEffect } from "react";
import type { Lang } from "@app/lib/text";
import type { PluginInfo } from "@app/lib/bot-types";

export function PluginHost({ plugin, lang, onClose, onSay }: { plugin: PluginInfo; lang: Lang; onClose: () => void; onSay: (text: string) => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-stretch sm:justify-end sm:p-3">
      <div className="flex h-[80dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-border-button-default bg-background-primary-default sm:h-full sm:w-[440px] sm:rounded-3xl">
        <header className="flex items-center justify-between border-b border-border-button-default px-3 py-2">
          <span className="text-body-2-semibold">{plugin.name[lang]}</span>
          <button type="button" onClick={onClose} className="text-caption-1-regular text-text-tertiary">close</button>
        </header>
        <iframe title={plugin.name[lang]} src={`/plugins/${plugin.id}/${plugin.id === "x" ? "" : "index.html"}`} className="min-h-0 flex-1 border-0" sandbox="allow-scripts allow-forms allow-popups" />
      </div>
    </div>
  );
}
