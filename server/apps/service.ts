import net from "node:net";
import type { AppSpec, Catalog } from "./catalog.ts";
import type { DockerDriver } from "./docker.ts";
import type { AppStatus, AppStore, InstalledApp } from "./store.ts";

export type AppErrorCode = "not_found" | "installed" | "docker" | "pull" | "timeout";

export class AppError extends Error {
  constructor(
    readonly code: AppErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface InstalledView {
  status: AppStatus;
  port: number;
  url: string;
}

export interface AppView extends AppSpec {
  installed?: InstalledView;
}

export interface AppsServiceDeps {
  docker: DockerDriver;
  store: AppStore;
  catalog: () => Promise<Catalog>;
  /** True when something already listens on the port. */
  probe: (port: number) => Promise<boolean>;
  basePort: number;
  timeoutMs?: number;
}

const PORT_SPAN = 100;
const DEFAULT_TIMEOUT_MS = 300_000;
const LOG_TAIL_DEFAULT = 200;
const LOG_TAIL_MAX = 2000;

/** A free TCP listener answers `connect`, anything else counts as free. */
export async function probePort(port: number): Promise<boolean> {
  const probed = Promise.withResolvers<boolean>();
  const socket = net.createConnection({ host: "127.0.0.1", port });
  const settle = (busy: boolean) => {
    probed.resolve(busy);
    socket.destroy();
  };
  socket.setTimeout(300, () => settle(true));
  socket.once("connect", () => settle(true));
  socket.once("error", () => settle(false));
  return probed.promise;
}

function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Docker call failed.";
}

export class AppsService {
  private readonly docker: DockerDriver;
  private readonly store: AppStore;
  private readonly catalog: () => Promise<Catalog>;
  private readonly probe: (port: number) => Promise<boolean>;
  private readonly basePort: number;
  private readonly timeoutMs: number;
  private readonly installing = new Map<string, Promise<InstalledApp>>();

  constructor(deps: AppsServiceDeps) {
    this.docker = deps.docker;
    this.store = deps.store;
    this.catalog = deps.catalog;
    this.probe = deps.probe;
    this.basePort = deps.basePort;
    this.timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async reconcile(): Promise<void> {
    await this.store.reconcile(this.docker);
  }

  async list(host: string): Promise<{ apps: AppView[]; failures: Catalog["failures"] }> {
    const { apps, failures } = await this.catalog();
    return {
      apps: apps.map((spec) => {
        const installed = this.store.get(spec.id);
        return installed
          ? { ...spec, installed: { status: installed.status, port: installed.port, url: `http://${host}:${installed.port}` } }
          : spec;
      }),
      failures,
    };
  }

  get(id: string): InstalledApp {
    const app = this.store.get(id);
    if (!app) throw new AppError("not_found", `App "${id}" is not installed.`, 404);
    return app;
  }

  async install(id: string): Promise<InstalledApp> {
    const inFlight = this.installing.get(id);
    if (inFlight) throw new AppError("installed", `App "${id}" is already installing.`, 409);
    const { apps } = await this.catalog();
    const spec = apps.find((app) => app.id === id);
    if (!spec) throw new AppError("not_found", `Unknown app "${id}".`, 404);
    const existing = this.store.get(id);
    if (existing && existing.status !== "failed") throw new AppError("installed", `App "${id}" is already installed.`, 409);
    if (existing?.containerId) await this.docker.remove(existing.containerId).catch(() => {});
    const run = this.startInstall(spec, existing);
    this.installing.set(id, run);
    try {
      return await run;
    } finally {
      this.installing.delete(id);
    }
  }

  private async startInstall(spec: AppSpec, existing: InstalledApp | undefined): Promise<InstalledApp> {
    const port = await this.allocatePort(spec.id);
    await this.store.put({ id: spec.id, status: "installing", port, installedAt: existing?.installedAt ?? Date.now() });

    let containerId: string | undefined;
    let aborted = false;
    let phase: "pull" | "create" | "start" = "pull";

    const rollback = async (message: string) => {
      aborted = true;
      if (containerId) {
        await this.docker.stop(containerId).catch(() => {});
        await this.docker.remove(containerId).catch(() => {});
      }
      await this.store.update(spec.id, { status: "failed", error: message, containerId: undefined }).catch(() => {});
    };

    const work = async (): Promise<void> => {
      await this.docker.pull(spec.image, () => {});
      if (aborted) return;
      phase = "create";
      containerId = await this.docker.create({
        id: spec.id,
        name: `pi-app-${spec.id}`,
        image: spec.image,
        containerPort: spec.containerPort,
        hostPort: port,
        ...(spec.env ? { env: spec.env } : {}),
        ...(spec.volume ? { volumeName: `pi-app-${spec.id}`, volumePath: spec.volume } : {}),
        ...(spec.resource?.memoryMb ? { memoryMb: spec.resource.memoryMb } : {}),
      });
      if (aborted) {
        await this.docker.remove(containerId).catch(() => {});
        return;
      }
      await this.store.update(spec.id, { containerId });
      phase = "start";
      await this.docker.start(containerId);
      if (!(await this.waitReady(containerId, port, 240_000))) throw new Error(`App did not become healthy on port ${port} within 240 s.`);
    };

    const timeout = Promise.withResolvers<"timeout">();
    const timer = setTimeout(() => timeout.resolve("timeout"), this.timeoutMs);
    try {
      const settled = work().then(() => "done" as const);
      settled.catch(() => {});
      const outcome = await Promise.race([settled, timeout.promise]);
      if (outcome === "timeout") {
        const message = `Install timed out after ${Math.round(this.timeoutMs / 1000)} s.`;
        await rollback(message);
        throw new AppError("timeout", message, 504);
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      const message = messageOf(error);
      await rollback(message);
      throw new AppError(phase === "pull" ? "pull" : "docker", message, phase === "pull" ? 502 : 500);
    } finally {
      clearTimeout(timer);
    }

    return this.store.update(spec.id, { status: "running", error: undefined });
  }

  async start(id: string): Promise<InstalledApp> {
    const app = this.get(id);
    if (app.status === "running") return app;
    if (!app.containerId) {
      await this.store.update(id, { status: "failed", error: "No container to start." });
      throw new AppError("docker", `App "${id}" has no container; reinstall it.`, 500);
    }
    try {
      await this.docker.start(app.containerId);
    } catch (error) {
      const message = messageOf(error);
      await this.store.update(id, { status: "failed", error: message });
      throw new AppError("docker", message, 500);
    }
    return this.store.update(id, { status: "running", error: undefined });
  }

  async stop(id: string): Promise<InstalledApp> {
    const app = this.get(id);
    if (app.containerId) {
      try {
        await this.docker.stop(app.containerId);
      } catch (error) {
        const message = messageOf(error);
        await this.store.update(id, { status: "failed", error: message });
        throw new AppError("docker", message, 500);
      }
    }
    return this.store.update(id, { status: "stopped", error: undefined });
  }

  async remove(id: string, withData: boolean): Promise<void> {
    const installing = this.installing.get(id);
    if (installing) await installing.catch(() => {});
    const app = this.get(id);
    if (app.containerId) {
      await this.docker.stop(app.containerId).catch(() => {});
      await this.docker.remove(app.containerId).catch(() => {});
    }
    if (withData) await this.docker.removeVolume(`pi-app-${id}`);
    await this.store.delete(id);
  }

  async logs(id: string, tail: number): Promise<string> {
    const app = this.get(id);
    if (!app.containerId) return "";
    const wanted = Number.isFinite(tail) ? Math.min(Math.max(Math.trunc(tail), 1), LOG_TAIL_MAX) : LOG_TAIL_DEFAULT;
    const text = await this.docker.logs(app.containerId, wanted).catch((error: unknown) => {
      throw new AppError("docker", messageOf(error), 500);
    });
    const lines = text.split("\n");
    if (lines.at(-1) === "") lines.pop();
    return lines.slice(-wanted).join("\n");
  }

  private async waitReady(containerId: string, port: number, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    await delay(300);
    while (Date.now() < deadline) {
      const info = await this.docker.inspect(containerId).catch(() => undefined);
      if (!info?.running) return false;
      if (info.health === "healthy") return true;
      if (!info.health && (await this.probe(port))) return true;
      await delay(500);
    }
    return false;
  }

  private async allocatePort(id: string): Promise<number> {
    const used = new Set(this.store.list().filter((app) => app.id !== id).map((app) => app.port));
    const last = Math.min(this.basePort + PORT_SPAN - 1, 65_535);
    for (let port = this.basePort; port <= last; port++) {
      if (used.has(port)) continue;
      if (await this.probe(port)) continue;
      return port;
    }
    throw new AppError("docker", `No free app port in ${this.basePort}-${last}.`, 503);
  }
}

export { LOG_TAIL_DEFAULT, LOG_TAIL_MAX };
