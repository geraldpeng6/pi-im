/**
 * Character-reveal pacing for streamed text. A tick reveals one character with
 * no backlog and up to four when far behind, so bursts catch up without a
 * visible dump.
 */
export interface RevealTuning {
  /** Characters per tick with no backlog. At least 1. */
  min: number;
  /** Characters per tick with `span` characters of backlog or more. */
  max: number;
  /** Backlog that reaches `max`. */
  span: number;
}

export const REVEAL_TUNING: RevealTuning = { min: 1, max: 4, span: 16 };

/**
 * Next revealed character count. Monotonic while the text only grows; snaps to
 * `length` when `complete`, when `shown` already covers it, and after the text
 * shrinks (a reset), so a replaced stream never ghosts old characters.
 */
export function nextRevealed(shown: number, length: number, complete: boolean, tuning: RevealTuning = REVEAL_TUNING): number {
  if (length <= 0) return 0;
  if (complete || shown >= length) return length;
  const current = Math.max(0, shown);
  const step = Math.min(tuning.max, Math.max(1, tuning.min) + Math.ceil((length - current) / Math.max(1, tuning.span)));
  return Math.min(length, current + step);
}
