import { RiArrowDownSLine, RiCheckLine, RiErrorWarningLine, RiRefreshLine, RiTimeLine } from "@remixicon/react";
import { useState } from "react";
import { Avatar } from "@/components/base/avatar/avatar";
import { Markdown } from "@app/components/Markdown";
import { ToolCard } from "@app/components/ToolCard";
import { cx } from "@/utils/cx";
import { useT } from "@app/lib/i18n";
import { clock, hueStyle, initials } from "@app/lib/store";
import type { ChatItem, ChatTool } from "@app/lib/types";

export interface MessageProps {
  item: ChatItem;
  showAvatar: boolean;
  showMeta: boolean;
  title: string;
  hue: number;
  onRetry?: (item: ChatItem) => void;
}

export function Message({ item, showAvatar, showMeta, title, hue, onRetry }: MessageProps) {
  const t = useT();
  const [showThinking, setShowThinking] = useState(false);
  if (item.role === "system") {
    return (
      <div className="my-3 flex justify-center">
        <span className="rounded-full border border-border-button-default bg-background-secondary-default/80 px-3 py-1 text-caption-2-regular text-text-tertiary">
          {item.system === "compacted" ? t("message.compacted") : item.system === "reset" ? t("message.reset") : item.system}
        </span>
      </div>
    );
  }

  const mine = item.role === "user";
  return (
    <div className={cx("flex w-full gap-2", mine ? "justify-end" : "justify-start", showMeta ? "mb-3" : "mb-0.5")}>
      {!mine ? (
        <div className="w-7 shrink-0 pt-0.5">{showAvatar ? <Avatar size="md" initials={initials(title)} style={hueStyle(hue)} className="size-7 text-caption-1-semibold" /> : null}</div>
      ) : null}
      <div className={cx("flex min-w-0 max-w-[min(84%,42rem)] flex-col", mine ? "items-end" : "items-start")}>
        {item.thinking ? (
          <button type="button" onClick={() => setShowThinking((v) => !v)} className="mb-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-caption-2-regular text-text-tertiary hover:text-text-secondary">
            <RiArrowDownSLine className={cx("size-3 transition-transform", showThinking && "rotate-180")} />
            {t("fold.thinking")}
          </button>
        ) : null}
        {item.thinking && showThinking ? (
          <div className="mb-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-dashed border-border-button-default px-3 py-2 text-caption-1-regular italic leading-relaxed text-text-tertiary">{item.thinking}</div>
        ) : null}
        {item.tools?.length ? (
          <div className="mb-1.5 flex w-full flex-col gap-1.5">
            {item.tools.map((tool: ChatTool) => <ToolCard key={tool.callId} tool={tool} />)}
          </div>
        ) : null}
        {item.text ? (
          <div
            className={cx(
              "rounded-2xl px-3.5 py-2.5 text-body-regular leading-relaxed shadow-sm",
              mine
                ? "rounded-br-md bg-accent-500 text-white"
                : "rounded-bl-md border border-border-button-default bg-background-primary-default text-text-primary",
              item.failed && "opacity-70",
            )}
          >
            <Markdown text={item.text} />
          </div>
        ) : null}
        {showMeta ? (
          <div className={cx("mt-1 flex items-center gap-1 text-caption-2-regular text-text-tertiary", mine && "flex-row-reverse")}>
            <span>{clock(item.at || Date.now())}</span>
            {mine ? (
              item.failed ? (
                <button type="button" onClick={() => onRetry?.(item)} className="inline-flex items-center gap-0.5 text-red-500">
                  <RiErrorWarningLine className="size-3" /> {t("message.retry")}
                </button>
              ) : item.queued ? (
                <RiTimeLine className="size-3" aria-label={t("message.queued")} />
              ) : item.optimistic ? (
                <RiTimeLine className="size-3" aria-label={t("message.sending")} />
              ) : (
                <RiCheckLine className="size-3" aria-label={t("message.sent")} />
              )
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function RetryPill({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" onClick={onClick} className="mx-auto my-2 inline-flex items-center gap-1 rounded-full border border-border-button-default bg-background-primary-default px-3 py-1 text-caption-1-medium text-text-secondary shadow-sm hover:bg-background-secondary-default">
      <RiRefreshLine className="size-3.5" /> {t("message.tryAgain")}
    </button>
  );
}
