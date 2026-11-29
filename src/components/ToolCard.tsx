import { RiArrowDownSLine, RiCheckLine, RiErrorWarningLine, RiTerminalBoxLine, RiToolsLine } from "@remixicon/react";
import { useState } from "react";
import { Spinner } from "@/components/base/spinner/spinner";
import { cx } from "@/utils/cx";
import { useT } from "@app/lib/i18n";
import type { ChatTool } from "@app/lib/types";

function argSummary(tool: ChatTool): string {
  try {
    const args = JSON.parse(tool.args || "{}") as Record<string, unknown>;
    return String(args.command ?? args.path ?? args.query ?? args.title ?? args.pattern ?? "");
  } catch {
    return "";
  }
}

export function ToolCard({ tool }: { tool: ChatTool }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const running = tool.status === "running" || tool.status === "pending" || tool.status === "sleeping" || tool.status === "waiting";
  const output = tool.output || tool.result;
  const summary = argSummary(tool);
  const Icon = tool.name === "bash" ? RiTerminalBoxLine : RiToolsLine;

  return (
    <div className={cx("overflow-hidden rounded-xl border bg-background-primary-default/70", tool.isError ? "border-red-300/70" : "border-border-button-default")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-background-secondary-default"
        aria-expanded={open}
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-background-secondary-default text-text-secondary">
          {running ? <Spinner size="sm" /> : tool.isError ? <RiErrorWarningLine className="size-3.5 text-red-500" /> : <Icon className="size-3.5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-caption-1-semibold text-text-primary">{tool.name}</span>
          {summary ? <span className="block truncate font-mono text-caption-2-regular text-text-tertiary">{summary}</span> : null}
        </span>
        {!running && !tool.isError ? <RiCheckLine className="size-3.5 shrink-0 text-emerald-500" /> : null}
        <RiArrowDownSLine className={cx("size-4 shrink-0 text-text-tertiary transition-transform", open && "rotate-180")} />
      </button>
      {open || running ? (
        <div className="border-t border-border-button-default">
          {tool.args ? <pre className="max-h-40 overflow-auto border-b border-border-button-default bg-background-secondary-default/60 p-2.5 font-mono text-caption-2-regular text-text-secondary">{pretty(tool.args)}</pre> : null}
          {output ? <pre className="max-h-72 overflow-auto p-2.5 font-mono text-caption-2-regular leading-relaxed text-text-secondary">{output}</pre> : null}
          {!output && running ? <div className="px-2.5 py-2 text-caption-2-regular text-text-tertiary">{t("tool.working")}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

function pretty(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}
