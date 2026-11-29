import { RiArrowUpLine, RiAttachment2, RiMicLine, RiSendPlane2Fill, RiStopCircleLine } from "@remixicon/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ComposerLoader } from "@/components/application/composer-loader/composer-loader";
import { IconButton } from "@/components/base/buttons/icon-button";
import { useLanguage, useT } from "@app/lib/i18n";
import { useState as useReactState } from "react";
import { cx } from "@/utils/cx";

type Mode = "steer" | "followUp";

interface SpeechResultEvent {
  results: { 0: { 0: { transcript: string } } };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
}

export interface ComposerProps {
  threadId: string;
  busy: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onSend: (text: string, mode: Mode) => void;
  onStop: () => void;
  enterSends: boolean;
  disabled?: boolean;
}

export function Composer({ threadId, busy, draft, onDraft, onSend, onStop, enterSends, disabled }: ComposerProps) {
  const t = useT();
  const { language } = useLanguage();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<Mode>("steer");
  const [listening, setListening] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  useEffect(() => {
    if (disabled) return;
    ref.current?.focus();
  }, [disabled]);

  const send = () => {
    const text = draft.trim();
    if (!text || disabled) return;
    onSend(text, mode);
    onDraft("");
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && enterSends) {
      event.preventDefault();
      send();
    }
  };

  const attach = async (file: File) => {
    if (!file) return;
    setAttaching(true);
    try {
      const response = await fetch(`/v1/threads/${threadId}/files`, {
        method: "POST",
        headers: { authorization: `Bearer ${localStorage.getItem("pi-im-token") ?? ""}`, "x-filename": encodeURIComponent(file.name), "content-type": "application/octet-stream" },
        body: file,
      });
      if (response.ok) {
        const data = (await response.json()) as { path: string; name: string };
        onDraft(`${draft}${draft ? "\n" : ""}[file: ${data.path}]\n`);
      }
    } finally {
      setAttaching(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const dictate = () => {
    const Ctor = (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
    if (!Ctor) return;
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = language === "zh" ? "zh-CN" : navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event) => {
      onDraft(draft + (draft ? " " : "") + event.results[0][0].transcript);
    };
    rec.onend = () => setListening(false);
    recognition.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1.5 sm:px-5">
      <ComposerLoader active={busy} className="mx-auto max-w-3xl">
        <div className={cx("flex items-end gap-1.5 rounded-[26px] border border-border-button-default bg-background-primary-default p-1.5 pl-3 shadow-lg transition-colors", "focus-within:border-accent-400/70")}>
          <button
            type="button"
            onClick={() => setMode(mode === "steer" ? "followUp" : "steer")}
            className="mb-1.5 shrink-0 rounded-full border border-border-button-default px-2 py-0.5 text-caption-2-semibold text-text-tertiary hover:text-text-secondary"
            title={mode === "steer" ? t("composer.steerHint") : t("composer.followUpHint")}
          >
            {mode === "steer" ? t("composer.steer") : t("composer.followUp")}
          </button>
          <textarea
            ref={ref}
            rows={1}
            value={draft}
            disabled={disabled}
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={onKey}
            placeholder={t("composer.placeholder")}
            aria-label={t("composer.placeholder")}
            className="max-h-40 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[16px] sm:text-body-regular text-text-primary outline-none placeholder:text-text-placeholder"
          />
          <IconButton
            size="small"
            aria-label={t("composer.attach")}
            icon={RiAttachment2}
            onClick={() => fileRef.current?.click()}
            disabled={attaching}
            className="mb-0.5 border-0 bg-transparent shadow-none"
          />
          <input ref={fileRef} type="file" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void attach(file); }} />
          {typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window) ? (
            <IconButton
              size="small"
              aria-label={listening ? t("composer.stopDictation") : t("composer.dictate")}
              onClick={dictate}
              className={cx("mb-0.5 border-0 bg-transparent shadow-none", listening && "text-accent-500")}
              icon={RiMicLine}
            />
          ) : null}
          {busy ? (
            <button type="button" onClick={onStop} aria-label={t("composer.stop")} className="mb-0.5 grid size-9 place-items-center rounded-full bg-accent-500 text-white transition-transform active:scale-95">
              <RiStopCircleLine className="size-4" />
            </button>
          ) : (
            <IconButton
              aria-label={t("composer.send")}
              onClick={send}
              disabled={!draft.trim() || disabled}
              className="mb-0.5 border-0 bg-accent-500 text-white shadow-none hover:bg-accent-600 disabled:bg-background-secondary-default disabled:text-text-tertiary"
              icon={draft.trim() ? RiArrowUpLine : RiSendPlane2Fill}
            />
          )}
        </div>
      </ComposerLoader>
      <div className="mx-auto mt-1 flex max-w-3xl items-center justify-center gap-2 text-caption-2-regular text-text-tertiary">
        <span>{t("composer.durable")}</span>
      </div>
    </div>
  );
}
