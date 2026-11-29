import type { View } from "@app/lib/types";

const TOKEN_KEY = "pi-im-token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode */
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch {
      /* not json */
    }
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

export interface StreamHandlers {
  onSnapshot: (view: View) => void;
  onView: (view: View) => void;
  onList: (thread: unknown) => void;
  onState: (state: "live" | "retrying" | "dead") => void;
}

/** Fetch-stream SSE reader with reconnect; EventSource cannot send bearer auth. */
export function openStream(threadId: string, handlers: StreamHandlers): () => void {
  const abort = new AbortController();
  let attempt = 0;
  let closed = false;

  const run = async () => {
    if (closed) return;
    const token = getToken();
    try {
      const response = await fetch(`/v1/threads/${threadId}/stream`, {
        headers: { authorization: `Bearer ${token ?? ""}`, accept: "text/event-stream" },
        signal: abort.signal,
      });
      if (response.status === 401) {
        handlers.onState("dead");
        closed = true;
        return;
      }
      if (!response.ok || !response.body) throw new Error(`stream ${response.status}`);
      attempt = 0;
      handlers.onState("live");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let split: number;
        while ((split = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const data = chunk
            .split("\n")
            .filter((line) => line.startsWith("data: "))
            .map((line) => line.slice(6))
            .join("\n");
          if (!data) continue;
          let message: { type: string } & Record<string, unknown>;
          try {
            message = JSON.parse(data);
          } catch {
            continue;
          }
          if (message.type === "snapshot" || message.type === "view") {
            (message.type === "snapshot" ? handlers.onSnapshot : handlers.onView)(message as unknown as View);
          } else if (message.type === "list") {
            handlers.onList(message.thread);
          }
        }
      }
      if (!closed) throw new Error("stream closed");
    } catch (error) {
      if (closed || abort.signal.aborted) return;
      handlers.onState("retrying");
      attempt += 1;
      setTimeout(run, Math.min(1000 * 2 ** attempt, 15_000));
    }
  };

  void run();
  return () => {
    closed = true;
    abort.abort();
  };
}
