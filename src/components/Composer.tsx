import { CircleXIcon, PaperclipIcon, PhoneIcon, SendIcon } from "@app/components/KubaiIcon";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ComposerLoader } from "@/components/application/composer-loader/composer-loader";
import { IconButton } from "@/components/base/buttons/icon-button";
import { useState as useReactState } from "react";
import { cx } from "@/utils/cx";
import { tr, type Lang } from "@app/lib/text";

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
  lang: Lang;
  disabled?: boolean;
}

function SendGlyph({ className }: { className?: string }) {
  return <SendIcon className={cx(className, "kubai-send")} />;
}

export function Composer({ threadId, busy, draft, onDraft, onSend, onStop, enterSends, lang, disabled }: ComposerProps) {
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
    rec.lang = navigator.language || "en-US";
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
            title={mode === "steer" ? "Steer: joins the current run" : "Follow-up: queued for after the answer"}
          >
            {mode === "steer" ? tr(lang, "steer", "插话") : tr(lang, "follow-up", "追问")}
          </button>
          <textarea
            ref={ref}
            rows={1}
            value={draft}
            disabled={disabled}
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={onKey}
            placeholder={tr(lang, "Message Pi", "给 Pi 发消息")}
            aria-label={tr(lang, "Message Pi", "给 Pi 发消息")}
            className="max-h-40 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[16px] sm:text-body-regular text-text-primary outline-none placeholder:text-text-placeholder"
          />
          <IconButton
            size="small"
            aria-label={tr(lang, "Attach file", "添加附件")}
            icon={PaperclipIcon}
            onClick={() => fileRef.current?.click()}
            disabled={attaching}
            className="mb-0.5 border-0 bg-transparent shadow-none"
          />
          <input ref={fileRef} type="file" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void attach(file); }} />
          {typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window) ? (
            <IconButton
              size="small"
              aria-label={listening ? tr(lang, "Stop dictation", "停止语音") : tr(lang, "Dictate", "语音输入")}
              onClick={dictate}
              className={cx("mb-0.5 border-0 bg-transparent shadow-none", listening && "text-accent-500")}
              icon={PhoneIcon}
            />
          ) : null}
          {busy ? (
            <button type="button" onClick={onStop} aria-label={tr(lang, "Stop", "停止")} className="mb-0.5 grid size-9 place-items-center rounded-full bg-accent-500 text-white transition-transform active:scale-95">
              <CircleXIcon className="size-4" />
            </button>
          ) : (
            <IconButton
              aria-label={tr(lang, "Send", "发送")}
              onClick={send}
              disabled={!draft.trim() || disabled}
              className="mb-0.5 border-0 bg-accent-500 text-white shadow-none hover:bg-accent-600 disabled:bg-background-secondary-default disabled:text-text-tertiary"
              icon={SendGlyph}
            />
          )}
        </div>
      </ComposerLoader>
      <div className="mx-auto mt-1 flex max-w-3xl items-center justify-center gap-2 text-caption-2-regular text-text-tertiary">
        <span>{tr(lang, "durable · survives restarts", "持久 · 重启不丢")}</span>
      </div>
    </div>
  );
}
