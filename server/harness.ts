import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Context } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai";
import {
  AssistantEntry,
  createRegistry,
  defineExtension,
  defineTool,
  Harness,
  section,
} from "@earendil-works/pi-durable";
import { CodingTools } from "@earendil-works/pi-durable/tools";
import { createPluginsExtension } from "./plugins/extension.ts";
import { createAppsExtension } from "./apps/extension.ts";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { DB_FILE, MARKS_FILE, MODEL_ID, MODEL_PROVIDER, WORK_DIR } from "./config.ts";
import * as catalog from "./catalog.ts";
import { magpieProvider } from "./provider.ts";
import type { ConversationId, ConversationView } from "@earendil-works/pi-durable";
import type { WatchHandle } from "@earendil-works/chord/watch";

const ctx = BACKGROUND_CONTEXT;
const INSTRUCTIONS = `You are Pi, an assistant living on the user's Mac. You are texting in a chat app, so write like a person texting: short paragraphs, no headings, no table unless asked, markdown only where it helps. Never announce tool use; just use the tools and tell the user the outcome. Ask before destructive commands.

You have read, write, edit and bash tools in your working directory. Use them for real work: checking files, fetching context, writing code. Keep the chat's title accurate with set_chat_title once its topic is clear. If a task will take a while, say one short line, then work.`;

export type Broadcast = (payload: unknown) => void;

interface Subscriber {
  send: Broadcast;
  watch: WatchHandle<ConversationView>;
}

let harnessPromise: Promise<Harness> | undefined;
const subscribers = new Map<string, Set<Subscriber>>();
const watches = new Map<string, WatchHandle<ConversationView>>();
const background = new Map<string, WatchHandle<ConversationView>>();
let marks: Record<string, Record<string, number>> = loadMarks();
let marksWriting: Promise<void> = Promise.resolve();

function loadMarks(): Record<string, Record<string, number>> {
  if (!existsSync(MARKS_FILE)) return {};
  try {
    return JSON.parse(readFileSync(MARKS_FILE, "utf8")) as Record<string, Record<string, number>>;
  } catch {
    return {};
  }
}

export function mark(threadId: string, entryId: number, at = Date.now()) {
  (marks[threadId] ??= {})[entryId] = at;
  const body = JSON.stringify(marks) + "\n";
  marksWriting = marksWriting.then(() => {
    const tmp = MARKS_FILE + ".tmp";
    writeFileSync(tmp, body, { mode: 0o600 });
    renameSync(tmp, MARKS_FILE);
  });
}

export function entryTime(threadId: string, entryId: number): number | undefined {
  return marks[threadId]?.[entryId];
}

const TitleTool = defineTool({
  name: "set_chat_title",
  description: "Rename the current chat to a short title (3-6 words) that describes its topic.",
  parameters: obj({ title: str() }),
  execute: async ({ title }, _api) => {
    const thread = catalog.list().find((t) => t.conversationId === _api.conversationId);
    if (thread) catalog.update(thread.id, { title: title.slice(0, 60), named: true });
    broadcastLists();
    return { output: [{ type: "text", text: `Renamed to "${title}".` }] };
  },
});

const PiIm = defineExtension({
  name: "pi-im",
  sections: [section("persona", () => INSTRUCTIONS, { tag: false })],
  tools: [TitleTool],
});

export function broadcastLists() {
  for (const set of subscribers.values()) {
    for (const sub of set) sub.send({ type: "list" });
  }
}

async function boot(): Promise<Harness> {
  const models = createModels();
  models.setProvider(magpieProvider);
  const registry = createRegistry();
  registry.install(CodingTools);
  registry.install(PiIm);
  const plugins = await createPluginsExtension();
  registry.install(plugins);
  const apps = await createAppsExtension();
  registry.install(apps);
  const storage = await openNodeSqliteStorage(DB_FILE);
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      identity: { attribution: { name: "pi-im", url: "http://localhost" } },
      settings: {
        stream: { timeoutMs: 180_000 },
        retry: { maxRetries: 2 },
        extensions: [CodingTools, PiIm, plugins, apps],
      },
      env: ({ cwd }) => new NodeExecutionEnv({ cwd: cwd ?? WORK_DIR }),
      onReport: (report) => {
        if (report.kind !== "task_faulted" && report.kind !== "storage_failed") return;
        console.error("[pi-durable]", JSON.stringify(report).slice(0, 800));
      },
    },
    ctx,
  );
  harness.resume();
  await seed(harness);
  for (const thread of catalog.list()) void ensureBackgroundWatch(thread.id).catch(() => {});
  return harness;
}

export async function getHarness(): Promise<Harness> {
  harnessPromise ??= boot();
  return harnessPromise;
}

export async function seed(harness: Harness) {
  if (catalog.list().length > 0) return;
  const conv = await harness.createConversation(
    { ownership: { kind: "ownerless" }, agent: { model: { provider: MODEL_PROVIDER, modelId: MODEL_ID } } },
    ctx,
  );
  const thread = catalog.create(conv.id, MODEL_ID, "Pi", 265);
  catalog.update(thread.id, { named: true });
  await conv.commit(
    (tx) =>
      tx.appendEntry(conv.id, {
        kind: "pi.assistant",
        data: { at: Date.now() },
        model: [
          {
            role: "assistant",
            content: [
              {
                type: "text",
                text: "Hey. I'm Pi — I live on this Mac, so this chat keeps going even if you close the tab or I restart. What are we doing?",
              },
            ],
            provider: MODEL_PROVIDER,
            model: MODEL_ID,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            stopReason: "stop",
            api: "openai-completions",
            timestamp: Date.now(),
          },
        ],
      }),
    ctx,
  );
}

export async function createThread(title = "New chat"): Promise<catalog.Thread> {
  const harness = await getHarness();
  const conv = await harness.createConversation(
    {
      ownership: { kind: "ownerless" },
      agent: {
        model: { provider: MODEL_PROVIDER, modelId: MODEL_ID },
        thinkingLevel: "medium",
        cwd: path.join(WORK_DIR, "shared"),
        instructions: INSTRUCTIONS,
      },
    },
    ctx,
  );
  const thread = catalog.create(conv.id, MODEL_ID, title);
  void ensureBackgroundWatch(thread.id).catch(() => {});
  broadcastLists();
  return thread;
}

export async function conversationFor(thread: catalog.Thread) {
  const harness = await getHarness();
  const conv = await harness.conversation(thread.conversationId as ConversationId, ctx);
  if (!conv) throw new Error("conversation missing");
  return conv;
}

export async function deleteThread(thread: catalog.Thread) {
  const conv = await conversationFor(thread).catch(() => undefined);
  await conv?.abort(ctx, { background: true }).catch(() => {});
  await stopWatch(thread.id);
  const bg = background.get(thread.id);
  background.delete(thread.id);
  await bg?.stop();
  catalog.remove(thread.id);
  broadcastLists();
}

async function ensureWatch(threadId: string): Promise<WatchHandle<ConversationView>> {
  const existing = watches.get(threadId);
  if (existing) return existing;
  const thread = catalog.get(threadId);
  if (!thread) throw new Error("no thread");
  const conv = await conversationFor(thread);
  const watch = await conv.watch(ctx, { min: 60, max: 120 });
  watches.set(threadId, watch);
  watch.start(async (call) => {
    if (call.kind !== "value") return;
    const sub = subscribers.get(threadId);
    if (!sub || sub.size === 0) return;
    for (const entry of call.value.entries) {
      if (!entryTime(threadId, entry.id)) mark(threadId, entry.id);
    }
    const newest = call.value.entries.at(-1);
    if (newest?.kind === "pi.assistant") {
      const text = (newest.model ?? [])
        .filter((m) => m.role === "assistant")
        .flatMap((m) => m.content.filter((b) => b.type === "text").map((b) => b.text))
        .join(" ");
      if (text) catalog.touch(threadId, text, { unread: true });
    }
    const payload = { type: "view", view: call.value };
    for (const s of sub) s.send(payload);
  });
  return watch;
}

async function ensureBackgroundWatch(threadId: string) {
  if (background.has(threadId)) return;
  const thread = catalog.get(threadId);
  if (!thread) return;
  const conv = await conversationFor(thread);
  const watch = await conv.watch(ctx, { min: 1, max: 2 });
  background.set(threadId, watch);
  watch.start(async (call) => {
    if (call.kind !== "value") return;
    for (const entry of call.value.entries) if (!entryTime(threadId, entry.id)) mark(threadId, entry.id);
    const newest = call.value.entries.at(-1);
    if (newest?.kind === "pi.assistant") {
      const text = (newest.model ?? [])
        .filter((m) => m.role === "assistant")
        .flatMap((m) => m.content.filter((b) => b.type === "text").map((b) => b.text))
        .join(" ");
      if (text) catalog.touch(threadId, text.replace(/\*\*/g, "").replace(/`/g, ""), { unread: subscribersOf(threadId) === 0 });
    }
    if (subscribersOf(threadId) === 0) broadcastLists();
  });
}

async function stopWatch(threadId: string) {
  const watch = watches.get(threadId);
  watches.delete(threadId);
  await watch?.stop();
}

export async function subscribe(threadId: string, send: Broadcast): Promise<() => void> {
  const watch = await ensureWatch(threadId);
  const set = subscribers.get(threadId) ?? new Set<Subscriber>();
  subscribers.set(threadId, set);
  const sub = { send, watch };
  set.add(sub);
  return () => {
    set.delete(sub);
    if (set.size === 0) {
      subscribers.delete(threadId);
      void stopWatch(threadId);
    }
  };
}

export function subscribersOf(threadId: string): number {
  return subscribers.get(threadId)?.size ?? 0;
}

export { ctx };
