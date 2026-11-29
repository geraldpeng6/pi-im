import { RiArrowDownSLine, RiCheckLine, RiErrorWarningLine, RiRefreshLine } from "@remixicon/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Spinner } from "@/components/base/spinner/spinner";
import { cx } from "@/utils/cx";

export type ExecutionStepKind = "thinking" | "tool";
export type ExecutionStepStatus = "running" | "done" | "error";

export interface ExecutionStep {
  id: string;
  kind: ExecutionStepKind;
  /** Tool name. Ignored for thinking steps. */
  name?: string;
  /** One-line argument summary or thinking excerpt. */
  text?: string;
  status: ExecutionStepStatus;
}

export interface ExecutionFoldLabels {
  /** Current-step line while the turn is running and no step is in flight. */
  running: string;
  /** Formats a settled duration given in whole seconds. */
  workedFor: (seconds: number) => string;
  /** Formats the step count, e.g. `(n) => `${n} steps``. */
  steps: (count: number) => string;
  /** Fallback label for a thinking step with no text. */
  thinking: string;
  /** Retry action label, rendered only when `onRetry` is supplied. */
  retry?: string;
}

export interface ExecutionFoldProps {
  steps: ExecutionStep[];
  startedAt: number | Date;
  endedAt?: number | Date;
  running: boolean;
  defaultOpen?: boolean;
  labels: ExecutionFoldLabels;
  onRetry?: () => void;
  /** Optional per-step detail, rendered while expanded. */
  children?: (step: ExecutionStep) => ReactNode;
  className?: string;
}

export interface ExecutionSummary {
  total: number;
  tools: number;
  thinking: number;
  running: number;
  done: number;
  errors: number;
}

/** Counts by kind and status; cheap enough to call on every render. */
export function summarizeSteps(steps: readonly ExecutionStep[]): ExecutionSummary {
  const summary: ExecutionSummary = { total: steps.length, tools: 0, thinking: 0, running: 0, done: 0, errors: 0 };
  for (const step of steps) {
    if (step.kind === "tool") summary.tools += 1;
    else summary.thinking += 1;
    if (step.status === "running") summary.running += 1;
    else if (step.status === "done") summary.done += 1;
    else summary.errors += 1;
  }
  return summary;
}

const toMs = (value: number | Date) => (typeof value === "number" ? value : value.getTime());

/**
 * Milliseconds since `startedAt`, refreshed once a second while `running`.
 * Freezes at the last tick when the turn settles.
 */
export function useElapsed(startedAt: number | Date, running: boolean): number {
  const start = toMs(startedAt);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const tick = () => setElapsed(Math.max(0, Date.now() - start));
    tick();
    if (!running) return;
    const id = window.setInterval(tick, 1_000);
    return () => window.clearInterval(id);
  }, [start, running]);

  return elapsed;
}

function StatusIcon({ status }: { status: ExecutionStepStatus }) {
  if (status === "running") return <Spinner size="xs" aria-hidden className="text-text-tertiary" />;
  if (status === "error") return <RiErrorWarningLine className="size-3.5 shrink-0 text-foreground-icon-error" aria-hidden />;
  return <RiCheckLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" aria-hidden />;
}

function currentLine(steps: readonly ExecutionStep[], running: boolean, thinking: string, fallback: string): string {
  if (!running) return fallback;
  const current = [...steps].reverse().find((step) => step.status === "running") ?? steps.at(-1);
  if (!current) return fallback;
  if (current.kind === "thinking") return current.text?.trim() || thinking;
  return [current.name, current.text].filter(Boolean).join(" · ") || fallback;
}

/**
 * One assistant turn's execution trail: collapsed to a single summary line once
 * it settles, open and shimmering while it runs. An errored step pins it open
 * so the failure cannot be collapsed out of sight.
 */
export function ExecutionFold({
  steps,
  startedAt,
  endedAt,
  running,
  defaultOpen,
  labels,
  onRetry,
  children,
  className,
}: ExecutionFoldProps) {
  const summary = summarizeSteps(steps);
  const errored = summary.errors > 0;
  const [open, setOpen] = useState(() => errored || running || Boolean(defaultOpen));
  const panelId = useId();
  const previousRunning = useRef(running);

  useEffect(() => {
    const wasRunning = previousRunning.current;
    previousRunning.current = running;
    if (errored) setOpen(true);
    else if (wasRunning && !running) setOpen(false);
  }, [running, errored]);

  const liveElapsed = useElapsed(startedAt, running);
  const end = endedAt === undefined ? undefined : toMs(endedAt);
  const elapsedMs = end === undefined ? liveElapsed : Math.min(liveElapsed, Math.max(0, end - toMs(startedAt)));
  const seconds = Math.round(elapsedMs / 1_000);
  const settledLabel = `${labels.workedFor(seconds)} · ${labels.steps(summary.total)}`;
  const headline = currentLine(steps, running, labels.thinking, labels.running);

  return (
    <div
      className={cx(
        "overflow-hidden rounded-xl border bg-background-primary-default/70",
        errored ? "border-border-error-default" : "border-border-button-default",
        className,
      )}
      aria-busy={running}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-start transition-colors hover:bg-background-secondary-default"
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-background-secondary-default">
          {running ? (
            <Spinner size="sm" aria-hidden className="text-text-secondary" />
          ) : errored ? (
            <RiErrorWarningLine className="size-3.5 text-foreground-icon-error" aria-hidden />
          ) : (
            <RiCheckLine className="size-3.5 text-foreground-icon-tertiary" aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">
          {running ? (
            <span aria-label={headline} className="agent-progress-loading-text block truncate text-caption-1-medium">
              {headline}
            </span>
          ) : (
            <span className="block truncate text-caption-1-medium text-text-secondary">{settledLabel}</span>
          )}
          <span className="mt-0.5 flex items-center gap-1.5 text-caption-2-regular text-text-tertiary">
            <span className="tabular-nums">{labels.workedFor(seconds)}</span>
            <span aria-hidden>·</span>
            <span>{labels.steps(summary.total)}</span>
            {errored ? (
              <>
                <span aria-hidden>·</span>
                <span className="text-text-error-primary">{labels.steps(summary.errors)}</span>
              </>
            ) : null}
          </span>
        </span>
        <RiArrowDownSLine
          className={cx("size-4 shrink-0 text-text-tertiary transition-transform motion-reduce:transition-none", open && "rotate-180")}
          aria-hidden
        />
      </button>

      <div
        role="group"
        aria-label={labels.steps(summary.total)}
        inert={!open}
        className={cx(
          "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div className="border-t border-border-button-default px-2.5 py-2">
            {steps.length === 0 ? (
              <p className="px-0.5 py-1 text-caption-2-regular text-text-tertiary">{labels.running}</p>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {steps.map((step) => (
                  <li key={step.id} className="flex items-start gap-2 rounded-md px-0.5 py-0.5">
                    <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
                      <StatusIcon status={step.status} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cx(
                          "block truncate text-caption-1-regular",
                          step.kind === "thinking" && "italic text-text-tertiary",
                          step.kind === "tool" && "font-mono text-caption-1-semibold text-text-primary",
                          step.status === "error" && "text-text-error-primary",
                        )}
                      >
                        {step.kind === "thinking" ? step.text?.trim() || labels.thinking : step.name || labels.running}
                      </span>
                      {step.kind === "tool" && step.text ? (
                        <span className="block truncate font-mono text-caption-2-regular text-text-tertiary">{step.text}</span>
                      ) : null}
                      {children?.(step)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {errored && onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-caption-1-medium text-text-error-primary outline-none hover:bg-background-tertiary-error focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <RiRefreshLine className="size-3.5" aria-hidden />
                {labels.retry ?? "retry"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
