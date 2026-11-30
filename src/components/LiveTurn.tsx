import { memo, useEffect, useMemo, useRef } from "react";
import { Avatar } from "@/components/base/avatar/avatar";
import { ExecutionFold } from "@app/components/ExecutionFold";
import { Markdown } from "@app/components/Markdown";
import { isToolActive, liveSteps } from "@app/lib/live-steps";
import { prettyJson } from "@app/lib/tool-text";
import { useSmoothedText } from "@app/lib/use-smoothed-text";
import { tr, type Lang } from "@app/lib/text";
import type { ChatLive } from "@app/lib/types";

import { cx } from "@/utils/cx";
export interface LiveTurnProps {
  live: ChatLive;
  lang: Lang;
  /** Called after every revealed text frame so the transcript can follow. */
  onGrow: () => void;
}

/**
 * The assistant turn currently streaming. Execution content (thinking, tools)
 * lives in one fold; answer text is revealed frame by frame and parsed only
 * when new characters land.
 */
export const LiveTurn = memo(function LiveTurn({ live, lang, onGrow }: LiveTurnProps) {
  const startedAt = useRef(Date.now()).current;
  const tools = live.tools ?? [];
  const steps = useMemo(() => liveSteps(live), [live.thinking, live.tools]);
  const smoothed = useSmoothedText(live.text ?? "", !live.busy);

  useEffect(() => {
    onGrow();
  }, [smoothed, onGrow]);

  return (
    <div className="flex gap-2">
      <div className="w-7 shrink-0 pt-0.5">
        <Avatar size="md" initials="P" className="size-7 bg-neutral-950 text-caption-1-semibold text-white dark:bg-white dark:text-neutral-950" />
      </div>
      <div className="min-w-0 w-full max-w-[84%] space-y-1.5">
        {steps.length ? (
          <ExecutionFold
            steps={steps}
            startedAt={startedAt}
            running={live.busy}
            labels={{
              running: tr(lang, "Working", "执行中"),
              workedFor: (seconds) => tr(lang, `worked for ${seconds}s`, `执行了 ${seconds} 秒`),
              steps: (n) => tr(lang, `${n} steps`, `${n} 步`),
              thinking: tr(lang, "Thinking", "思考"),
            }}
          >
            {(step) => {
              if (step.kind === "thinking") {
                return live.thinking ? <StreamPre text={live.thinking} className="font-sans italic text-text-tertiary" /> : null;
              }
              const tool = tools.find((candidate) => candidate.callId === step.id);
              if (!tool) return null;
              const output = tool.output || tool.result;
              return (
                <div className="mt-1 space-y-1">
                  {tool.args ? (
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background-secondary-default/60 p-2 font-mono text-caption-2-regular text-text-secondary">
                      {prettyJson(tool.args)}
                    </pre>
                  ) : null}
                  {output ? (
                    <StreamPre text={output} />
                  ) : isToolActive(tool) ? (
                    <p className="px-0.5 text-caption-2-regular text-text-tertiary">{tr(lang, "working…", "处理中…")}</p>
                  ) : null}
                </div>
              );
            }}
          </ExecutionFold>
        ) : null}
        {smoothed ? (
          <div className="rounded-2xl rounded-bl-md border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular leading-relaxed shadow-sm">
            <Markdown text={smoothed} cursor={live.busy} />
          </div>
        ) : null}
      </div>
    </div>
  );
});

/** Output panel that follows the tail unless the reader scrolled away. */
function StreamPre({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [text]);

  return (
    <pre
      ref={ref}
      onScroll={() => {
        const el = ref.current;
        if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 16;
      }}
      className={cx("mt-0.5 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background-secondary-default/60 p-2 font-mono text-caption-2-regular leading-relaxed text-text-secondary", className)}
    >
      {text}
    </pre>
  );
}
