import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { THREADS_FILE } from "./config.ts";

export interface Thread {
  id: string;
  conversationId: number;
  title: string;
  createdAt: number;
  lastAt: number;
  preview: string;
  unread: number;
  pinned: boolean;
  model: string;
  hue: number;
  named: boolean;
}

let threads: Thread[] = load();
let writing: Promise<void> = Promise.resolve();

function load(): Thread[] {
  if (!existsSync(THREADS_FILE)) return [];
  try {
    return JSON.parse(readFileSync(THREADS_FILE, "utf8")) as Thread[];
  } catch {
    return [];
  }
}

function persist() {
  const body = JSON.stringify(threads, null, 2) + "\n";
  writing = writing.then(() => {
    const tmp = THREADS_FILE + ".tmp";
    writeFileSync(tmp, body, { mode: 0o600 });
    renameSync(tmp, THREADS_FILE);
  });
}

export function list(): Thread[] {
  return [...threads].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastAt - a.lastAt);
}

export function get(id: string): Thread | undefined {
  return threads.find((t) => t.id === id);
}

export function create(conversationId: number, model: string, title = "New chat", hue = Math.floor(Math.random() * 360)): Thread {
  const now = Date.now();
  const thread: Thread = {
    id: randomUUID(),
    conversationId,
    title,
    createdAt: now,
    lastAt: now,
    preview: "",
    unread: 0,
    pinned: false,
    model,
    hue,
    named: title !== "New chat",
  };
  threads.push(thread);
  persist();
  return thread;
}

export function update(id: string, patch: Partial<Thread>): Thread | undefined {
  const thread = get(id);
  if (!thread) return undefined;
  Object.assign(thread, patch);
  persist();
  return thread;
}

export function touch(id: string, preview: string, opts: { unread?: boolean; titleFrom?: string } = {}) {
  const thread = get(id);
  if (!thread) return;
  thread.lastAt = Date.now();
  if (preview) thread.preview = preview.slice(0, 120);
  if (opts.unread) thread.unread += 1;
  if (opts.titleFrom && !thread.named) {
    thread.title = opts.titleFrom.replace(/\s+/g, " ").trim().slice(0, 42) || "New chat";
    thread.named = true;
  }
  persist();
}

export function remove(id: string) {
  threads = threads.filter((t) => t.id !== id);
  persist();
}

export function markSeen(id: string) {
  const thread = get(id);
  if (!thread || thread.unread === 0) return;
  thread.unread = 0;
  persist();
}
