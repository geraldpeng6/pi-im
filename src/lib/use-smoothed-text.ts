import { useEffect, useRef, useState } from "react";
import { nextRevealed } from "./smooth";

/**
 * Reveals `text` progressively on animation frames. Snaps to the end when
 * `complete`, and back to the start when the text is replaced by a shorter one.
 */
export function useSmoothedText(text: string, complete = false): string {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  const latest = useRef({ text, complete });
  latest.current = { text, complete };
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const run = () => {
      frame.current = null;
      const { text: target, complete: done } = latest.current;
      const next = nextRevealed(shownRef.current, target.length, done);
      if (next !== shownRef.current) {
        shownRef.current = next;
        setShown(next);
      }
      if (next < target.length) frame.current = requestAnimationFrame(run);
    };
    if (frame.current === null) frame.current = requestAnimationFrame(run);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [text, complete]);

  return text.slice(0, Math.min(shown, text.length));
}
