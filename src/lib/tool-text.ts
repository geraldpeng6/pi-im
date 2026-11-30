const ARG_KEYS = ["command", "path", "query", "title", "pattern"] as const;

/** One-line argument summary: the first useful argument, or the raw args. */
export function summarizeArgs(raw: string | undefined, max = 100): string {
  if (!raw) return "";
  try {
    const args = JSON.parse(raw) as Record<string, unknown>;
    for (const key of ARG_KEYS) {
      const value = args[key];
      if (value !== undefined && value !== null && value !== "") return String(value).slice(0, max);
    }
    return raw.slice(0, max);
  } catch {
    return raw.slice(0, max);
  }
}

/** Indented JSON when `raw` parses, the original text otherwise. */
export function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}
