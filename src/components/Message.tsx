import { RiCheckLine, RiErrorWarningLine, RiTimeLine } from "@remixicon/react";
import { Avatar } from "@/components/base/avatar/avatar";
import { ExecutionFold, type ExecutionStep } from "@app/components/ExecutionFold";
import { Markdown } from "@app/components/Markdown";
import { clock, hueStyle, initials } from "@app/lib/store";
import { tr, type Lang } from "@app/lib/text";
import type { ChatItem } from "@app/lib/types";
import { cx } from "@/utils/cx";

export interface MessageProps {
  item: ChatItem;
  showAvatar: boolean;
  showMeta: boolean;
  title: string;
  hue: number;
  lang: Lang;
  onRetry?: (item: ChatItem) => void;
}

function summarizeArgs(raw: string): string {
  if (!raw) return "";
  try {
    const args = JSON.parse(raw) as Record<string, unknown>;
    return String(args.command ?? args.path ?? args.query ?? args.title ?? args.pattern ?? raw).slice(0, 100);
  } catch {
    return raw.slice(0, 100);
  }
}

export function Message({ item, showAvatar, showMeta, title, hue, lang, onRetry }: MessageProps) {
  if (item.role === "system") {
    return (
      <div className="my-3 flex justify-center">
        <span className="rounded-full border border-border-button-default bg-background-secondary-default/80 px-3 py-1 text-caption-2-regular text-text-tertiary">
          {item.system === "compacted" ? tr(lang, "Context compacted", "上下文已压缩") : item.system === "reset" ? tr(lang, "New task", "新任务") : item.system}
        </span>
      </div>
    );
  }

  const mine = item.role === "user";
  const steps: ExecutionStep[] = [
    ...(item.thinking ? [{ id: `t${item.id}`, kind: "thinking" as const, text: item.thinking.slice(0, 160), status: "done" as const }] : []),
    ...(item.tools ?? []).map((tool) => ({
      id: tool.callId,
      kind: "tool" as const,
      name: tool.name,
      text: summarizeArgs(tool.args),
      status: tool.isError ? ("error" as const) : tool.status === "done" ? ("done" as const) : ("running" as const),
    })),
  ];

  return (
    <div className={cx("flex w-full gap-2", mine ? "justify-end" : "justify-start", showMeta ? "mb-3" : "mb-0.5")}>
      {!mine ? (
        <div className="w-7 shrink-0 pt-0.5">{showAvatar ? <Avatar size="md" initials={initials(title)} style={hueStyle(hue)} className="size-7 text-caption-1-semibold" /> : null}</div>
      ) : null}
      <div className={cx("flex min-w-0 max-w-[min(84%,42rem)] flex-col", mine ? "items-end" : "items-start")}>
        {steps.length ? (
          <ExecutionFold
            steps={steps}
            running={steps.some((s) => s.status === "running")}
            startedAt={item.at}
            endedAt={steps.some((s) => s.status === "running") ? undefined : item.endAt ?? item.at}
            defaultOpen={item.tools?.some((t) => t.status !== "done")}
            onRetry={() => onRetry?.(item)}
            labels={{
              running: tr(lang, "Working", "执行中"),
              workedFor: (seconds) => tr(lang, `worked for ${seconds}s`, `执行了 ${seconds} 秒`),
              steps: (n) => tr(lang, `${n} steps`, `${n} 步`),
              thinking: tr(lang, "Thinking", "思考"),
              retry: tr(lang, "Retry", "重试"),
            }}
          >
            {(step) => {
              const tool = item.tools?.find((t) => t.callId === step.id);
              if (tool?.result) return <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-caption-2-regular text-text-secondary">{tool.result}</pre>;
              if (step.kind === "thinking" && item.thinking) return <div className="whitespace-pre-wrap text-caption-2-regular italic text-text-tertiary">{item.thinking}</div>;
              return null;
            }}
          </ExecutionFold>
        ) : null}
        {item.text ? (
          <div className={cx("rounded-2xl px-3.5 py-2.5 text-body-regular leading-relaxed shadow-sm", mine ? "rounded-br-md bg-accent-500 text-white" : "rounded-bl-md border border-border-button-default bg-background-primary-default text-text-primary", item.failed && "opacity-70")}>
            <Markdown text={item.text} />
          </div>
        ) : null}
        {showMeta ? (
          <div className={cx("mt-1 flex items-center gap-1 text-caption-2-regular text-text-tertiary", mine && "flex-row-reverse")}>
            <span>{clock(item.at || Date.now())}</span>
            {mine ? item.failed ? (
              <button type="button" onClick={() => onRetry?.(item)} className="inline-flex items-center gap-0.5 text-red-500"><RiErrorWarningLine className="size-3" /> {tr(lang, "retry", "重试")}</button>
            ) : item.queued || item.optimistic ? <RiTimeLine className="size-3" aria-label="queued" /> : <RiCheckLine className="size-3" aria-label="sent" /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
