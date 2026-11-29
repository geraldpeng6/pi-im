import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Conversation } from "@earendil-works/pi-durable";
import type { ConversationView } from "@earendil-works/pi-durable";
import type { WatchHandle } from "@earendil-works/chord/watch";
import { DATA_DIR, MODEL_ID, MODEL_PROVIDER, WORK_DIR } from "./config.ts";
import { entryTime, getHarness, mark } from "./harness.ts";
import { ctx } from "./harness.ts";

const FILE = path.join(DATA_DIR, "bot.json");
const BOT = { id: "bot", title: "Pi", hue: 265, model: MODEL_ID };

const INSTRUCTIONS = `You are Pi, a durable bot living on the user's Mac, talking in a chat app. Write like a person texting: short, no headings, markdown only where it helps. Always answer in the language the user writes (Chinese or English). Never announce tool use; use tools and report the outcome. Ask before destructive commands.

You have read, write, edit, bash, a plugin registry, and plugin pages. Use list_plugins and open_plugin when a plugin fits. A new task resets the context, so put durable facts in notes when useful.`;

let current: Conversation | undefined;
let greeting = false;
const subscribers = new Set<(payload: unknown) => void>();
let watch: WatchHandle<ConversationView> | undefined;

function pointer(): number | undefined {
  if (!existsSync(FILE)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(FILE, "utf8")) as { conversationId?: number };
    return raw.conversationId;
  } catch {
    return undefined;
  }
}

function setPointer(id: number) {
  const tmp = FILE + ".tmp";
  writeFileSync(tmp, JSON.stringify({ conversationId: id }) + "\n", { mode: 0o600 });
  renameSync(tmp, FILE);
}

export async function bot(): Promise<Conversation> {
  if (current) return current;
  const harness = await getHarness();
  const id = pointer();
  current = id ? await harness.conversation(id as never, ctx) : undefined;
  if (!current) {
    current = await harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: {
          model: { provider: MODEL_PROVIDER, modelId: MODEL_ID },
          thinkingLevel: "medium",
          cwd: path.join(WORK_DIR, "bot"),
          instructions: INSTRUCTIONS,
        },
      },
      ctx,
    );
    setPointer(current.id);
    await current.commit(
      (tx) =>
        tx.appendEntry(current!.id, {
          kind: "pi.assistant",
          data: { at: Date.now() },
          model: [
            {
              role: "assistant",
              content: [{ type: "text", text: "Hey — Pi here. What are we doing?\n\n你好，我是 Pi。要做什么？" }],
              provider: MODEL_PROVIDER,
              model: MODEL_ID,
              usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
              stopReason: "stop",
              api: "openai-completions",
              timestamp: Date.now(),
            },
          ],
        }),
      ctx,
    );
  }
  return current;
}

export async function subscribeBot(send: (payload: unknown) => void): Promise<() => void> {
  const conv = await bot();
  if (!watch) {
    watch = await conv.watch(ctx, { min: 60, max: 120 });
    watch.start(async (call) => {
      if (call.kind !== "value") return;
      for (const entry of call.value.entries) if (!entryTime("bot", entry.id)) mark("bot", entry.id);
      const payload = { type: "view", view: call.value };
      for (const send of subscribers) send(payload);
    });
  }
  subscribers.add(send);
  return () => {
    subscribers.delete(send);
    if (subscribers.size === 0) {
      void watch?.stop();
      watch = undefined;
    }
  };
}

export async function markers(): Promise<{ id: number; at: number; title: string }[]> {
  const conv = await bot();
  const page = await conv.entries({ order: "ascending" }, 1000, undefined, ctx);
  const out: { id: number; at: number; title: string }[] = [];
  let pending: { id: number; at: number; title: string } | undefined;
  for (const entry of page.items) {
    if (entry.kind === "pi.reset") {
      if (pending) out.push(pending);
      pending = { id: entry.id, at: 0, title: "Task" };
    } else if (pending && (entry.kind === "app.chat" || entry.kind === "pi.user")) {
      const data = entry.data as { text?: string } | undefined;
      pending.title = (data?.text ?? "Task").slice(0, 60);
      out.push(pending);
      pending = undefined;
    }
  }
  return out.reverse();
}

export { BOT };
