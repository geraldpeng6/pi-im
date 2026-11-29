import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadCatalog } from "../server/apps/catalog.ts";

const GOOD = {
  id: "open-webui",
  name: { en: "Open WebUI", zh: "Open WebUI" },
  description: { en: "Chat.", zh: "聊天。" },
  image: "ghcr.io/open-webui/open-webui:main",
  containerPort: 8080,
  env: { WEBUI_AUTH: "false" },
  volume: "/app/backend/data",
  resource: { memoryMb: 2048 },
};

async function catalogFile(body: unknown): Promise<{ file: string; done: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "pi-apps-catalog-"));
  const file = path.join(dir, "catalog.json");
  await writeFile(file, typeof body === "string" ? body : JSON.stringify(body));
  return { file, done: () => rm(dir, { recursive: true, force: true }) };
}

test("loads a valid entry with every optional field", async (t) => {
  const { file, done } = await catalogFile({ apps: [GOOD] });
  t.after(done);
  const { apps, failures } = await loadCatalog(file);
  assert.deepEqual(failures, []);
  assert.deepEqual(apps, [GOOD]);
});

test("accepts an entry without optional fields", async (t) => {
  const { id, name, description, image, containerPort } = GOOD;
  const { file, done } = await catalogFile({ apps: [{ id, name, description, image, containerPort }] });
  t.after(done);
  const { apps, failures } = await loadCatalog(file);
  assert.deepEqual(failures, []);
  assert.equal(apps[0]?.env, undefined);
  assert.equal(apps[0]?.volume, undefined);
});

test("reports each invalid entry and keeps the valid ones", async (t) => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["Bad-Id", { ...GOOD, id: "Bad-Id" }],
    ["x", { ...GOOD, id: "x" }],
    ["missing-zh", { ...GOOD, id: "missing-zh", name: { en: "Only English" } }],
    ["blank-en", { ...GOOD, id: "blank-en", description: { en: "  ", zh: "x" } }],
    ["no-image", { ...GOOD, id: "no-image", image: " " }],
    ["bad-port", { ...GOOD, id: "bad-port", containerPort: 70000 }],
    ["float-port", { ...GOOD, id: "float-port", containerPort: 8080.5 }],
    ["env-number", { ...GOOD, id: "env-number", env: { N: 1 } }],
    ["env-key", { ...GOOD, id: "env-key", env: { "A B": "x" } }],
    ["relative-volume", { ...GOOD, id: "relative-volume", volume: "data" }],
    ["bad-memory", { ...GOOD, id: "bad-memory", resource: { memoryMb: 0 } }],
    ["duplicate", { ...GOOD, id: "open-webui" }],
  ];
  const { file, done } = await catalogFile({ apps: [...cases.map(([, entry]) => entry), GOOD] });
  t.after(done);
  const { apps, failures } = await loadCatalog(file);
  assert.deepEqual(apps.map((app) => app.id), [GOOD.id]);
  assert.deepEqual(failures.map((failure) => failure.id), cases.filter(([name]) => name !== "duplicate").map(([name]) => name).concat("open-webui"));
});

test("reports a broken document instead of throwing", async (t) => {
  const broken = await catalogFile("{ nope");
  const shape = await catalogFile({ catalog: [] });
  t.after(broken.done);
  t.after(shape.done);
  for (const file of [broken.file, shape.file]) {
    const { apps, failures } = await loadCatalog(file);
    assert.deepEqual(apps, []);
    assert.deepEqual(failures.map((failure) => failure.id), ["catalog"]);
  }
  const missing = await loadCatalog("/definitely/not/here/catalog.json");
  assert.deepEqual(missing.apps, []);
  assert.equal(missing.failures[0]?.id, "catalog");
});
