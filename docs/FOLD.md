# ExecutionFold

Collapsible execution trail for one assistant turn. While the turn runs the fold
stays open with a shimmering current-step line, a step count and a live timer.
Once the last step settles it auto-collapses to `worked for 12s · 4 steps`.
A failed step pins it open with a red accent so the error cannot be folded away.

## Usage

```tsx
import { ExecutionFold, summarizeSteps, type ExecutionStep } from "@/components/ExecutionFold";

const labels = {
  running: "Working…",
  workedFor: (seconds: number) => `worked for ${seconds}s`,
  steps: (count: number) => `${count} ${count === 1 ? "step" : "steps"}`,
  thinking: "thinking",
  retry: "retry",
};

export function Turn({ steps, startedAt, endedAt }: { steps: ExecutionStep[]; startedAt: number; endedAt?: number }) {
  return (
    <ExecutionFold
      steps={steps}
      startedAt={startedAt}
      endedAt={endedAt}
      running={endedAt === undefined}
      labels={labels}
      onRetry={() => rerun()}
    >
      {(step) => (step.name === "bash" && step.text ? <pre>{step.text}</pre> : null)}
    </ExecutionFold>
  );
}
```

The fold is uncontrolled: it owns its open state. Start it with `defaultOpen`
when the turn should reveal immediately.

## Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `steps` | `ExecutionStep[]` | required | Ordered trail. Empty arrays render the running line only. |
| `startedAt` | `number \| Date` | required | Epoch ms or `Date` the turn started. |
| `endedAt` | `number \| Date` | — | Settle time, used to freeze the timer. |
| `running` | `boolean` | required | Drives the spinner, shimmer and auto-collapse. |
| `defaultOpen` | `boolean` | `running` | Initial expanded state. |
| `labels` | `ExecutionFoldLabels` | required | Required copy, see below. |
| `onRetry` | `() => void` | — | Renders `labels.retry` when a step errored. |
| `children` | `(step) => ReactNode` | — | Per-step detail rendered while expanded. |
| `className` | `string` | — | Container classes. |

`ExecutionStep`: `{ id, kind: "thinking" | "tool", name?, text?, status: "running" | "done" | "error" }`.
Tool rows use `name` plus a one-line `text` summary; thinking rows render `text`
italic and truncated.

`ExecutionFoldLabels`: `{ running, workedFor(seconds), steps(count), thinking, retry? }`.
`steps` also formats the collapsed error count, so keep it short and
grammatical with any count.

## Behaviour

- The header is a `<button aria-expanded>` toggling a `grid-rows` height
  transition; reduced-motion users get the state change without the animation.
- Collapsed by default once `running` is false. Settling the last step
  auto-collapses an open fold unless any step errored.
- Uses BoardUI semantic tokens only, so dark mode follows automatically.

## Helpers

`summarizeSteps(steps)` counts by kind and status:
`{ total, tools, thinking, running, done, errors }`.

`useElapsed(startedAt, running)` returns elapsed milliseconds, re-rendering once
a second while `running` and freezing otherwise. Pass an `endedAt` to the
component to clamp the displayed duration.

## Live turns

`LiveTurn` (`src/components/LiveTurn.tsx`) renders the in-flight assistant turn
with one fold: one running/done thinking step plus one step per tool call,
keyed by `callId`, with arguments and output in scrollable detail. It starts
expanded while the turn runs and auto-collapses when the turn settles. Answer
text is revealed by `useSmoothedText` on animation frames and drawn with the
memoized `Markdown`; the caret follows only while the turn is busy.

`liveSteps(live)` builds those steps outside React so the mapping is unit
tested; thinking carries a 160-character excerpt in the headline and the full
text in the expanded row.
