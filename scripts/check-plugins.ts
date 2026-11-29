import "./plugin-check-env.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { callPluginTool, listPlugins, loadPlugin, parseManifest, PluginError } from "../server/plugins/loader.ts";

const scratch = process.env.IM_PLUGINS_DIR!;

function pass(line: string) {
  console.log(`PASS ${line}`);
}

const bad = [
  ["Bad", { id: "Bad", version: 1, name: { en: "x", zh: "x" }, description: { en: "x", zh: "x" }, entry: "index.html", tools: [] }],
  ["trav", { id: "trav", version: 1, name: { en: "x", zh: "x" }, description: { en: "x", zh: "x" }, entry: "../index.html", tools: [] }],
  ["missing", { id: "missing", version: 1, name: { en: "x", zh: "x" }, description: { en: "x", zh: "x" }, entry: "nope.html", tools: [] }],
  ["mismatch", { id: "other", version: 1, name: { en: "x", zh: "x" }, description: { en: "x", zh: "x" }, entry: "index.html", tools: [] }],
  ["schema", { id: "schema", version: 1, name: { en: "x", zh: "x" }, description: { en: "x", zh: "x" }, entry: "index.html", tools: [{ name: "bad", description: "x", parameters: { type: "nonsense" } }] }],
] as const;
for (const [dir, manifest] of bad) {
  mkdirSync(path.join(scratch, dir));
  writeFileSync(path.join(scratch, dir, "plugin.json"), JSON.stringify(manifest));
}

const expectReject = async (label: string, run: () => unknown) => {
  await assert.rejects(async () => run(), PluginError);
  pass(`rejected ${label}`);
};

await expectReject("uppercase id", () => parseManifest({ ...bad[0][1] }, "Bad"));
await expectReject("traversal entry", () => parseManifest({ ...bad[1][1] }, "trav"));
await expectReject("id/directory mismatch", () => parseManifest({ ...bad[3][1] }, "mismatch"));
await expectReject("bad tool name", () =>
  parseManifest({ id: "tools", version: 1, name: { en: "x", zh: "x" }, description: { en: "x", zh: "x" }, entry: "index.html", tools: [{ name: "Bad Name", description: "x", parameters: {} }] }, "tools"),
);
await expectReject("missing entry file (load)", () => loadPlugin("missing"));
await expectReject("invalid parameters schema (load)", () => loadPlugin("schema"));

const { plugins, failures } = await listPlugins();
const ids = plugins.map((plugin) => plugin.id);
assert.deepEqual(ids.filter((id) => !bad.some(([dir]) => dir === id)), ["clock", "notes", "system"]);
assert.equal(failures.filter((failure) => !bad.some(([dir]) => dir === failure.id)).length, 0, "unexpected valid-plugin failure");
pass(`loaded ${ids.join(", ")} (${failures.length} broken directories reported)`);

assert.ok(failures.some((failure) => failure.id === "missing"));
pass("listPlugins reported the missing-entry plugin");

for (const plugin of plugins) {
  if (bad.some(([dir]) => dir === plugin.id)) continue;
  assert.ok(plugin.entry.endsWith(".html"));
  const toolsFile = plugin.toolsFile;
  if (toolsFile) {
    const checked = spawnSync(process.execPath, ["--check", toolsFile], { encoding: "utf8" });
    assert.equal(checked.status, 0, `${plugin.id} handler syntax: ${checked.stderr}`);
    pass(`node --check ${plugin.id}/tools.mjs`);
  }
}

const notes = plugins.find((plugin) => plugin.id === "notes");
assert.ok(notes);
const dataDir = path.join(process.env.IM_DATA_DIR!, "plugins", "notes");
mkdirSync(dataDir, { recursive: true });

const added = await callPluginTool(notes, "add", { text: "first note" }, { dataDir, lang: "en" });
assert.match(added.text, /Added note/);
pass("notes.add");
const listed = await callPluginTool(notes, "list", {}, { dataDir, lang: "en" });
assert.match(listed.text, /first note/);
pass("notes.list");
const id = String((added.details?.note as { id?: string } | undefined)?.id ?? "");
assert.ok(id);
await callPluginTool(notes, "delete", { id }, { dataDir, lang: "en" });
assert.equal((await callPluginTool(notes, "list", {}, { dataDir, lang: "en" })).text, "No notes yet.");
pass("notes.delete");

for (const plugin of plugins) {
  for (const tool of plugin.tools) {
    if (plugin.id === "notes") continue;
    const result = await callPluginTool(plugin, tool.name, {}, { dataDir, lang: "zh" });
    assert.ok(result.text.length > 0);
    pass(`${plugin.id}.${tool.name}`);
  }
}

const clock = plugins.find((plugin) => plugin.id === "clock");
assert.ok(clock);
const now = await callPluginTool(clock, "now", { timezones: ["UTC", "Asia/Tokyo"] }, { dataDir, lang: "en" });
assert.match(now.text, /Asia\/Tokyo/);
pass("clock.now zones");
console.log("\nall plugin checks passed");

const { createPluginsExtension } = await import("../server/plugins/extension.ts");
const extension = await createPluginsExtension();
const names = (extension.tools ?? []).map((tool) => tool.name);
for (const expected of ["list_plugins", "open_plugin", "plugin__clock__now", "plugin__notes__add", "plugin__notes__list", "plugin__notes__delete", "plugin__system__status"]) {
  assert.ok(names.includes(expected), `extension registers ${expected}`);
}
pass(`extension registers ${names.length} tools`);

const open = (extension.tools ?? []).find((tool) => tool.name === "open_plugin");
assert.ok(open);
const opened = await open.execute({ id: "clock" }, undefined as never, undefined as never);
assert.ok("details" in opened && opened.details);
assert.equal((opened.details as unknown as { plugin: { id: string } }).plugin.id, "clock");
pass("open_plugin returns details.plugin");

const systemTool = (extension.tools ?? []).find((tool) => tool.name === "plugin__system__status");
assert.ok(systemTool);
const status = await systemTool.execute({}, undefined as never, undefined as never);
assert.ok("details" in status && status.details);
pass("plugin tool result carries details.plugin");

const { default: express } = await import("express");
const { pluginsRouter } = await import("../server/plugins/router.ts");
const app = express();
app.use(express.json());
app.use(pluginsRouter());
const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", () => resolve()));
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
try {
  const list = await fetch(`${base}/v1/plugins`);
  assert.equal(list.status, 200);
  const body = (await list.json()) as { plugins: { id: string; uiUrl: string; tools: unknown }[] };
  assert.deepEqual(body.plugins.map((plugin) => plugin.id), ["clock", "notes", "system"]);
  assert.ok(body.plugins.every((plugin) => plugin.uiUrl.startsWith("/plugins/")));
  assert.ok(body.plugins.every((plugin) => !("dir" in plugin)));
  pass("GET /v1/plugins lists manifests without handler code");

  const page = await fetch(`${base}/plugins/clock/index.html`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /^text\/html/);
  pass("GET /plugins/clock/index.html");

  const dotted = await fetch(`${base}/plugins/clock/./index.html`);
  assert.equal(dotted.status, 200);
  pass("dot path resolves");

  const escaped = await fetch(`${base}/plugins/clock/%2e%2e/plugin.json`);
  assert.equal(escaped.status, 404);
  pass("static path cannot escape the plugin directory");

  const bogus = await fetch(`${base}/plugins/clock/%2e%2e%2f%2e%2e%2fpackage.json`);
  assert.equal(bogus.status, 404);
  pass("two-level escape is a 404");

  const call = await fetch(`${base}/v1/plugins/clock/call/now`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args: { timezones: ["UTC"] } }) });
  assert.equal(call.status, 200);
  const reply = (await call.json()) as { ok: boolean; text: string };
  assert.equal(reply.ok, true);
  assert.match(reply.text, /UTC/);
  pass("POST /v1/plugins/clock/call/now");

  const invalid = await fetch(`${base}/v1/plugins/notes/call/add`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(invalid.status, 400);
  const invalidBody = (await invalid.json()) as { error: { code: string } };
  assert.equal(invalidBody.error.code, "invalid_args");
  pass("tool arguments are schema-checked");

  const unknownTool = await fetch(`${base}/v1/plugins/clock/call/nope`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(unknownTool.status, 404);
  const unknownPlugin = await fetch(`${base}/v1/plugins/nope/call/x`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(unknownPlugin.status, 404);
  pass("unknown plugin and tool are 404");
} finally {
  server.close();
}
console.log("\nrouter checks passed");
