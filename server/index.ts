import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import express, { type NextFunction, type Request, type Response } from "express";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { LiveDoc, type ConversationId, type EntryId, type SubmissionId } from "@earendil-works/pi-durable";
import { AUTH_MODE, DATA_DIR, HOST, MODEL_ID, PORT, ROOT, TOKEN, WORK_DIR } from "./config.ts";
import * as catalog from "./catalog.ts";
import { BOT, bot, markers, subscribeBot } from "./bot.ts";
import { pluginsRouter } from "./plugins/router.ts";
import { appsRouter } from "./apps/router.ts";
import { appsService } from "./apps/runtime.ts";
import { normalize } from "./format.ts";
import {
  conversationFor,
  createThread,
  ctx,
  deleteThread,
  entryTime,
  getHarness,
  mark,
  subscribe,
  broadcastLists,
} from "./harness.ts";
import type { Thread } from "./catalog.ts";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

function keyOk(given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

app.get("/healthz", (_req, res) => res.json({ ok: true }));

app.use((req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith("/v1/") || AUTH_MODE === "none") return next();
  const header = req.headers.authorization?.replace(/^Bearer\s+/i, "") ?? (req.headers["x-pi-token"] as string | undefined);
  if (!keyOk(header)) return res.status(401).json({ error: { code: "unauthorized", message: "Bad or missing device token." } });
  next();
});

app.use(pluginsRouter());
app.use(await appsRouter(await appsService()));

function threadOf(req: Request): Thread | undefined {
  return catalog.get(String(req.params.id ?? ""));
}

function itemPayload(thread: Thread, view: Parameters<typeof normalize>[0]) {
  return normalize(view, { id: thread.id, title: thread.title, hue: thread.hue, model: thread.model }, (id) => entryTime(thread.id, id));
}

app.get("/v1/session", async (_req, res) => {
  res.json({
    name: "Pi IM",
    version: 1,
    auth: AUTH_MODE,
    model: MODEL_ID,
    dataDir: DATA_DIR,
    workDir: path.dirname(DATA_DIR),
    capabilities: ["stream", "pwa"],
  });
});

app.get("/v1/models", async (_req, res) => {
  res.json({ models: [{ id: MODEL_ID, label: "Pi", provider: "magpie" }], default: MODEL_ID });
});

function botPayload(view: Parameters<typeof normalize>[0]) {
  return normalize(view, BOT, (id) => entryTime(BOT.id, id));
}

app.get("/v1/bot", async (_req, res) => {
  const conv = await bot();
  const harness = await getHarness();
  const live = await harness.snapshot(LiveDoc, conv.id, ctx).catch(() => undefined);
  res.json({ id: BOT.id, title: BOT.title, busy: Boolean(live?.run), failure: live?.runFailure?.reason });
});

app.get("/v1/bot/markers", async (_req, res) => {
  res.json({ tasks: await markers() });
});

app.get("/v1/bot/messages", async (req, res) => {
  const conv = await bot();
  const limit = Math.min(Number(req.query.limit ?? 40), 100);
  const maxEntryId = req.query.before ? ((Number(req.query.before) - 1) as EntryId) : undefined;
  const page = await conv.entries({ order: "descending", ...(maxEntryId ? { maxEntryId } : {}) }, limit, undefined, ctx);
  for (const entry of page.items) if (!entryTime(BOT.id, entry.id)) mark(BOT.id, entry.id);
  const view = { conversation: { id: conv.id }, entries: [...page.items].reverse(), docs: {} } as Parameters<typeof normalize>[0];
  const payload = botPayload(view);
  res.json({ items: payload.items });
});

app.post("/v1/bot/messages", async (req, res) => {
  const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  const requestId = typeof req.body?.requestId === "string" ? req.body.requestId.slice(0, 128) : "";
  if (!content || !requestId) return res.status(400).json({ error: { code: "invalid", message: "content and requestId are required." } });
  const whenBusy = req.body?.whenBusy === "followUp" ? "followUp" : "steer";
  const conv = await bot();
  const at = Date.now();
  const submission = await conv.submit(
    { type: "input", content, whenBusy, requestId, entry: { kind: "app.chat", data: { text: content, at, clientId: req.body?.clientId ?? requestId } } },
    ctx,
  );
  res.status(202).json({ submissionId: submission.id, status: "queued", at });
});

app.delete("/v1/bot/messages/:submissionId", async (req, res) => {
  const harness = await getHarness();
  const conv = await bot();
  const result = await harness.abortSubmission(Number(req.params.submissionId) as SubmissionId, ctx, conv.id);
  res.json({ result });
});

app.post("/v1/bot/reset", async (_req, res) => {
  const conv = await bot();
  await conv.reset(undefined, ctx);
  res.json({ ok: true });
});

app.post("/v1/bot/abort", async (_req, res) => {
  const conv = await bot();
  await conv.abort(ctx, { background: true });
  res.json({ ok: true });
});

app.get("/v1/bot/stream", async (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  let seq = 0;
  const send = (data: unknown) => {
    if (res.writableEnded) return;
    res.write(`id: ${++seq}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  send({ type: "hello", at: Date.now() });
  const conv = await bot();
  const initial = await conv.watch(ctx);
  send({ type: "snapshot", ...botPayload(initial.value) });
  await initial.stop();
  const unsubscribe = await subscribeBot((payload) => {
    const view = (payload as { view: Parameters<typeof normalize>[0] }).view;
    send({ type: "view", ...botPayload(view) });
  });
  const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
    res.end();
  });
});

app.get("/v1/threads", async (_req, res) => {
  const harness = await getHarness();
  const rows = await Promise.all(
    catalog.list().map(async (thread) => {
      const live = await harness.snapshot(LiveDoc, thread.conversationId as ConversationId, ctx).catch(() => undefined);
      const conv = await conversationFor(thread).catch(() => undefined);
      const newest = conv ? (await conv.entries({ order: "descending" }, 1, undefined, ctx)).items[0] : undefined;
      let preview = thread.preview;
      if (newest?.kind === "pi.assistant") {
        const text = (newest.model ?? [])
          .filter((m) => m.role === "assistant")
          .flatMap((m) => m.content.filter((b) => b.type === "text").map((b) => b.text))
          .join(" ");
        if (text) preview = text.replace(/\*\*/g, "").replace(/`/g, "").slice(0, 120);
      }
      return { ...thread, preview, busy: Boolean(live?.run), failure: live?.runFailure?.reason };
    }),
  );
  res.json({ threads: rows });
});

app.post("/v1/threads", async (req, res) => {
  const title = typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim().slice(0, 60) : "New chat";
  const thread = await createThread(title);
  res.status(201).json({ thread: { ...thread, busy: false } });
});

app.patch("/v1/threads/:id", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  const patch: Partial<Thread> = {};
  if (typeof req.body?.title === "string" && req.body.title.trim()) {
    patch.title = req.body.title.trim().slice(0, 60);
    patch.named = true;
  }
  if (typeof req.body?.pinned === "boolean") patch.pinned = req.body.pinned;
  catalog.update(thread.id, patch);
  broadcastLists();
  res.json({ thread: catalog.get(thread.id) });
});

app.delete("/v1/threads/:id", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  await deleteThread(thread);
  res.json({ ok: true });
});

app.get("/v1/threads/:id/messages", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  const conv = await conversationFor(thread);
  const limit = Math.min(Number(req.query.limit ?? 40), 100);
  const cursor = typeof req.query.cursor === "string" ? JSON.parse(Buffer.from(req.query.cursor, "base64url").toString()) : undefined;
  const maxEntryId = req.query.before ? ((Number(req.query.before) - 1) as EntryId) : undefined;
  const page = await conv.entries({ order: "descending", ...(maxEntryId ? { maxEntryId } : {}) }, limit, cursor, ctx);
  for (const entry of page.items) if (!entryTime(thread.id, entry.id)) mark(thread.id, entry.id);
  const view = { conversation: { id: conv.id }, entries: [...page.items].reverse(), docs: {} } as Parameters<typeof normalize>[0];
  const payload = normalize(view, { id: thread.id, title: thread.title, hue: thread.hue, model: thread.model }, (id) => entryTime(thread.id, id));
  res.json({
    items: payload.items,
    next: page.next ? Buffer.from(JSON.stringify(page.next)).toString("base64url") : undefined,
  });
});

app.post("/v1/threads/:id/messages", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  const requestId = typeof req.body?.requestId === "string" ? req.body.requestId.slice(0, 128) : "";
  if (!content || !requestId) return res.status(400).json({ error: { code: "invalid", message: "content and requestId are required." } });
  const whenBusy = req.body?.whenBusy === "followUp" ? "followUp" : "steer";
  const conv = await conversationFor(thread);
  const at = Date.now();
  const submission = await conv.submit(
    { type: "input", content, whenBusy, requestId, entry: { kind: "app.chat", data: { text: content, at, clientId: typeof req.body?.clientId === "string" ? req.body.clientId : requestId } } },
    ctx,
  );
  catalog.touch(thread.id, content, { titleFrom: content });
  if (!thread.named) catalog.update(thread.id, { named: false });
  broadcastLists();
  res.status(202).json({ submissionId: submission.id, status: "queued", at });
});

app.post("/v1/threads/:id/files", express.raw({ type: "*/*", limit: "25mb" }), async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: { code: "invalid", message: "Empty upload." } });
  const raw = decodeURIComponent(String(req.headers["x-filename"] ?? "file"));
  const name = raw.replace(/[^\w.\- ()]/g, "_").slice(-80) || "file";
  const dir = path.join(WORK_DIR, "shared", "files");
  await mkdir(dir, { recursive: true });
  const filename = `${Date.now().toString(36)}-${name}`;
  await writeFile(path.join(dir, filename), req.body);
  res.status(201).json({ path: `files/${filename}`, name, size: req.body.length });
});

app.delete("/v1/threads/:id/messages/:submissionId", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  const harness = await getHarness();
  const result = await harness.abortSubmission(Number(req.params.submissionId) as SubmissionId, ctx, thread.conversationId as ConversationId);
  res.json({ result });
});

app.post("/v1/threads/:id/abort", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  const conv = await conversationFor(thread);
  await conv.abort(ctx, { background: true });
  res.json({ ok: true });
});

app.post("/v1/threads/:id/seen", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  catalog.markSeen(thread.id);
  broadcastLists();
  res.json({ ok: true });
});

app.get("/v1/threads/:id/stream", async (req, res) => {
  const thread = threadOf(req);
  if (!thread) return res.status(404).json({ error: { code: "not_found", message: "No such chat." } });
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  let seq = 0;
  const send = (data: unknown) => {
    if (res.writableEnded) return;
    res.write(`id: ${++seq}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  send({ type: "hello", at: Date.now() });
  const conv = await conversationFor(thread);
  const initial = await conv.watch(ctx);
  send({ type: "snapshot", ...itemPayload(thread, initial.value) });
  await initial.stop();

  let unsubscribe = () => {};
  try {
    unsubscribe = await subscribe(thread.id, (payload) => {
      if ((payload as { type?: string }).type === "list") {
        send({ type: "list", thread: catalog.get(thread.id) });
        return;
      }
      const view = (payload as { view: Parameters<typeof normalize>[0] }).view;
      send({ type: "view", ...itemPayload(thread, view) });
    });
  } catch (error) {
    send({ type: "fault", message: (error as Error).message });
  }

  const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
    res.end();
  });
});

const dist = path.join(ROOT, "dist");
app.use(express.static(dist, { setHeaders: (res, file) => {
  if (file.endsWith("sw.js") || file.endsWith("index.html") || file.endsWith("offline.html")) res.setHeader("Cache-Control", "no-cache");
} }));
app.get(/.*/, (req, res, next) => {
  if (req.path.startsWith("/v1/") || req.path.includes(".")) return next();
  res.sendFile(path.join(dist, "index.html"));
});

app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(500).json({ error: { code: "internal", message: error.message } });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`pi-im on http://${HOST}:${PORT}`);
  if (AUTH_MODE === "none") console.log("auth: off (tailnet only)");
  else console.log(`token: ${TOKEN}`);
});

void getHarness().catch((error) => {
  console.error("harness failed to open", error);
});

async function shutdown() {
  server.close();
  const harness = await harnessPromiseSafe();
  await harness?.close(BACKGROUND_CONTEXT);
  process.exit(0);
}

async function harnessPromiseSafe() {
  try {
    return await getHarness();
  } catch {
    return undefined;
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
