import assert from "node:assert/strict";
import { once } from "node:events";
import { setImmediate } from "node:timers/promises";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express, { type NextFunction, type Request, type Response } from "express";
import type { AppSpec } from "../server/apps/catalog.ts";
import type { CreateAppOptions, DockerDriver } from "../server/apps/docker.ts";
import { appsRouter } from "../server/apps/router.ts";
import { AppsService } from "../server/apps/service.ts";
import { AppStore, type InstalledApp } from "../server/apps/store.ts";

const SPEC: AppSpec = {
  id: "demo",
  name: { en: "Demo", zh: "演示" },
  description: { en: "Demo app.", zh: "演示。" },
  image: "example/demo:1",
  containerPort: 8080,
  env: { MODE: "test" },
  volume: "/data",
  resource: { memoryMb: 256 },
};
const BASE = 23_000;

class FakeDocker implements DockerDriver {
  readonly calls: string[] = [];
  readonly containers = new Map<string, { options: CreateAppOptions; running: boolean }>();
  readonly busy = new Set<number>();
  readonly volumesRemoved: string[] = [];
  pullError: Error | undefined;
  pullGate: Promise<void> | undefined;
  lastTail = 0;
  inspectError: Error | undefined;
  logLines = 0;
  private next = 0;

  async pull(image: string, onProgress: (message: string) => void): Promise<void> {
    this.calls.push(`pull:${image}`);
    onProgress("pulling");
    if (this.pullGate) await this.pullGate;
    if (this.pullError) throw this.pullError;
  }

  async create(options: CreateAppOptions): Promise<string> {
    this.calls.push(`create:${options.name}:${options.hostPort}`);
    const id = `container-${++this.next}`;
    this.containers.set(id, { options, running: false });
    return id;
  }

  async start(id: string): Promise<void> {
    this.calls.push(`start:${id}`);
    const container = this.containers.get(id);
    if (!container) throw new Error("no such container");
    container.running = true;
    this.busy.add(container.options.hostPort);
  }

  async stop(id: string): Promise<void> {
    this.calls.push(`stop:${id}`);
    const container = this.containers.get(id);
    if (container) { container.running = false; this.busy.delete(container.options.hostPort); }
  }

  async remove(id: string): Promise<void> {
    this.calls.push(`remove:${id}`);
    const container = this.containers.get(id);
    if (container) this.busy.delete(container.options.hostPort);
    this.containers.delete(id);
  }

  async removeVolume(name: string): Promise<void> {
    this.volumesRemoved.push(name);
  }

  async inspect(id: string) {
    if (this.inspectError) throw this.inspectError;
    const container = this.containers.get(id);
    return container ? { id, running: container.running } : undefined;
  }

  async logs(id: string, tail: number): Promise<string> {
    this.lastTail = tail;
    if (!this.logLines) return "line\n";
    return Array.from({ length: this.logLines }, (_, index) => `line ${index + 1}`).join("\n");
  }
}

interface Harness {
  fake: FakeDocker;
  store: AppStore;
  service: AppsService;
  storeFile: string;
  url: string;
  close: () => Promise<void>;
}

async function harness(options: { basePort?: number; timeoutMs?: number } = {}): Promise<Harness> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "pi-apps-router-"));
  const storeFile = path.join(dir, "apps.json");
  const store = await AppStore.open(storeFile);
  const fake = new FakeDocker();
  const service = new AppsService({
    docker: fake,
    store,
    catalog: async () => ({ apps: [SPEC], failures: [] }),
    probe: async (port) => fake.busy.has(port),
    basePort: options.basePort ?? BASE,
    timeoutMs: options.timeoutMs,
  });
  const app = express();
  app.use(express.json());
  app.use(appsRouter(service));
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ ok: false, error: { code: "internal", message: error.message } });
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    fake,
    store,
    service,
    storeFile,
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
      await rm(dir, { recursive: true, force: true });
    },
  };
}

async function call(h: Harness, method: string, route: string) {
  const response = await fetch(`${h.url}${route}`, { method });
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

test("lists catalog entries with failures and no installs", async (t) => {
  const h = await harness();
  t.after(h.close);
  const { status, body } = await call(h, "GET", "/v1/apps");
  assert.equal(status, 200);
  assert.deepEqual((body.apps as AppSpec[]).map((app) => app.id), ["demo"]);
  assert.deepEqual(body.failures, []);
  assert.equal((body.apps as Array<Record<string, unknown>>)[0]?.installed, undefined);
});

test("404s an unknown app", async (t) => {
  const h = await harness();
  t.after(h.close);
  const { status, body } = await call(h, "POST", "/v1/apps/nope/install");
  assert.equal(status, 404);
  assert.equal((body.error as { code: string }).code, "not_found");
});

test("installs, persists, reports, and rejects a second install", async (t) => {
  const h = await harness();
  t.after(h.close);
  const install = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(install.status, 200);
  const app = install.body.app as InstalledApp;
  assert.equal(app.status, "running");
  assert.equal(app.port, BASE);
  assert.deepEqual(h.fake.calls, [`pull:${SPEC.image}`, `create:pi-app-demo:${BASE}`, `start:${app.containerId}`]);

  const created = h.fake.containers.get(String(app.containerId))!;
  assert.deepEqual(created.options.env, SPEC.env);
  assert.equal(created.options.volumeName, "pi-app-demo");
  assert.equal(created.options.memoryMb, 256);
  assert.equal(created.options.containerPort, 8080);

  const saved = JSON.parse(await readFile(h.storeFile, "utf8")) as {
    apps: InstalledApp[];
  };
  assert.equal(saved.apps[0]?.status, "running");

  const again = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(again.status, 409);
  assert.equal((again.body.error as { code: string }).code, "installed");

  const listed = await call(h, "GET", "/v1/apps");
  const installed = (listed.body.apps as Array<{ installed?: { status: string; port: number; url: string } }>)[0]?.installed;
  assert.equal(installed?.status, "running");
  assert.equal(installed?.port, BASE);
  assert.match(String(installed?.url), /^http:\/\/127\.0\.0\.1:\d+$/);
});

test("rejects a concurrent install with 409 while the first is running", async (t) => {
  const h = await harness();
  t.after(h.close);
  const gate = Promise.withResolvers<void>();
  h.fake.pullGate = gate.promise;
  const first = call(h, "POST", "/v1/apps/demo/install");
  await setImmediate();
  const second = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(second.status, 409);
  assert.equal((second.body.error as { code: string }).code, "installed");
  assert.equal(h.store.get("demo")?.status, "installing");
  gate.resolve();
  const finished = await first;
  assert.equal(finished.status, 200);
  assert.equal(h.store.get("demo")?.status, "running");
});

test("rolls back to failed when the pull fails", async (t) => {
  const h = await harness();
  t.after(h.close);
  h.fake.pullError = new Error("manifest unknown");
  const { status, body } = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(status, 502);
  assert.deepEqual(body.error, { code: "pull", message: "manifest unknown" });
  assert.deepEqual(h.fake.calls, [`pull:${SPEC.image}`]);
  assert.equal(h.store.get("demo")?.status, "failed");
  assert.equal(h.store.get("demo")?.error, "manifest unknown");
  assert.equal(h.store.get("demo")?.containerId, undefined);
});

test("rolls back a created container when the start fails", async (t) => {
  const h = await harness();
  t.after(h.close);
  const start = h.fake.start.bind(h.fake);
  h.fake.start = async () => {
    throw new Error("port taken");
  };
  const { status, body } = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(status, 500);
  assert.equal((body.error as { code: string }).code, "docker");
  assert.equal(h.fake.containers.size, 0);
  assert.ok(h.fake.calls.some((entry) => entry.startsWith("remove:")));
  assert.equal(h.store.get("demo")?.status, "failed");
  h.fake.start = start;
});

test("times out and cleans up a hanging pull", async (t) => {
  const h = await harness({ timeoutMs: 25 });
  t.after(h.close);
  const gate = Promise.withResolvers<void>();
  h.fake.pullGate = gate.promise;
  const { status, body } = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(status, 504);
  assert.equal((body.error as { code: string }).code, "timeout");
  assert.equal(h.store.get("demo")?.status, "failed");
  gate.resolve();
  await setImmediate();
  assert.ok(!h.fake.calls.some((entry) => entry.startsWith("create:")));
});

test("reports port exhaustion", async (t) => {
  const h = await harness({ basePort: 24_000 });
  t.after(h.close);
  for (let port = 24_000; port < 24_100; port++) h.fake.busy.add(port);
  const { status, body } = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(status, 503);
  assert.equal((body.error as { code: string }).code, "docker");
  assert.equal(h.store.get("demo"), undefined);
  assert.deepEqual(h.fake.calls, []);
});

test("skips occupied and already assigned ports", async (t) => {
  const h = await harness();
  t.after(h.close);
  h.fake.busy.add(BASE);
  const install = await call(h, "POST", "/v1/apps/demo/install");
  assert.equal(install.status, 200);
  assert.equal((install.body.app as InstalledApp).port, BASE + 1);
});

test("starts, stops, and reports status", async (t) => {
  const h = await harness();
  t.after(h.close);
  const installed = (await call(h, "POST", "/v1/apps/demo/install")).body.app as InstalledApp;

  const stopped = await call(h, "POST", "/v1/apps/demo/stop");
  assert.equal(stopped.status, 200);
  assert.equal((stopped.body.app as InstalledApp).status, "stopped");

  const status = await call(h, "GET", "/v1/apps/demo/status");
  assert.equal(status.status, 200);
  assert.equal((status.body.app as InstalledApp).status, "stopped");

  const started = await call(h, "POST", "/v1/apps/demo/start");
  assert.equal(started.status, 200);
  assert.equal((started.body.app as InstalledApp).status, "running");
  assert.equal(h.fake.containers.get(String(installed.containerId))?.running, true);
});

test("removes the container and, with data=1, the volume", async (t) => {
  const h = await harness();
  t.after(h.close);
  await call(h, "POST", "/v1/apps/demo/install");
  const removed = await call(h, "DELETE", "/v1/apps/demo?data=1");
  assert.equal(removed.status, 200);
  assert.deepEqual(h.fake.volumesRemoved, ["pi-app-demo"]);
  assert.equal(h.fake.containers.size, 0);
  assert.equal(h.store.get("demo"), undefined);
  assert.equal((await call(h, "GET", "/v1/apps/demo/status")).status, 404);
});

test("caps the log tail", async (t) => {
  const h = await harness();
  t.after(h.close);
  await call(h, "POST", "/v1/apps/demo/install");
  h.fake.logLines = 3000;

  const big = await call(h, "GET", "/v1/apps/demo/logs?tail=5000");
  assert.equal(big.status, 200);
  assert.equal(h.fake.lastTail, 2000);
  const lines = String(big.body.logs).split("\n");
  assert.equal(lines.length, 2000);
  assert.equal(lines.at(-1), "line 3000");

  const small = await call(h, "GET", "/v1/apps/demo/logs?tail=3");
  assert.equal(String(small.body.logs).split("\n").length, 3);

  await call(h, "GET", "/v1/apps/demo/logs");
  assert.equal(h.fake.lastTail, 200);
});

test("404s logs and status for an uninstalled app", async (t) => {
  const h = await harness();
  t.after(h.close);
  assert.equal((await call(h, "GET", "/v1/apps/demo/logs")).status, 404);
  assert.equal((await call(h, "GET", "/v1/apps/demo/status")).status, 404);
});

test("reconcile marks missing containers failed and running ones running", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "pi-apps-reconcile-"));
  const file = path.join(dir, "apps.json");
  const docker = new FakeDocker();
  try {
    const store = await AppStore.open(file);
    const missing = await docker.create({ ...SPEC, name: "pi-app-demo", hostPort: BASE });
    await store.put({ id: "gone", status: "running", port: BASE, containerId: "vanished", installedAt: 1 });
    await store.put({ id: "demo", status: "running", port: BASE + 1, containerId: missing, installedAt: 2 });
    await store.reconcile(docker);
    assert.equal(store.get("gone")?.status, "failed");
    assert.equal(store.get("demo")?.status, "stopped");

    await docker.start(missing);
    await store.update("demo", { status: "running" });
    await store.reconcile(docker);
    assert.equal(store.get("demo")?.status, "running");

    docker.inspectError = new Error("docker unavailable");
    await store.reconcile(docker);
    assert.equal(store.get("demo")?.status, "failed");
    assert.equal(store.get("demo")?.error, "docker unavailable");

    const reopened = await AppStore.open(file);
    assert.equal(reopened.get("gone")?.status, "failed");
    assert.deepEqual(reopened.list().map((app) => app.id), ["gone", "demo"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
