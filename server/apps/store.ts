import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ContainerInfo, DockerDriver } from "./docker.ts";
import { isRecord } from "./object.ts";

export type AppStatus = "installing" | "running" | "stopped" | "failed";

export interface InstalledApp {
  id: string;
  status: AppStatus;
  port: number;
  containerId?: string;
  installedAt: number;
  error?: string;
}

const STATUSES: AppStatus[] = ["installing", "running", "stopped", "failed"];

function parseInstalled(value: unknown): InstalledApp | undefined {
  if (!isRecord(value)) return undefined;
  const { id, status, port, containerId, installedAt, error } = value;
  if (typeof id !== "string" || id.length === 0) return undefined;
  if (typeof status !== "string" || !STATUSES.includes(status as AppStatus)) return undefined;
  if (typeof port !== "number" || !Number.isInteger(port)) return undefined;
  if (typeof installedAt !== "number") return undefined;
  return {
    id,
    status: status as AppStatus,
    port,
    ...(typeof containerId === "string" ? { containerId } : {}),
    installedAt,
    ...(typeof error === "string" ? { error } : {}),
  };
}

/** Managed install state in `data/apps.json`; every write replaces the file atomically. */
export class AppStore {
  private apps = new Map<string, InstalledApp>();
  private writing: Promise<void> = Promise.resolve();

  private constructor(private readonly file: string) {}

  static async open(file: string): Promise<AppStore> {
    const store = new AppStore(file);
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return store;
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return store;
    }
    const records = isRecord(parsed) && Array.isArray(parsed.apps) ? parsed.apps : [];
    for (const record of records) {
      const app = parseInstalled(record);
      if (app) store.apps.set(app.id, app);
    }
    return store;
  }

  list(): InstalledApp[] {
    return [...this.apps.values()];
  }

  get(id: string): InstalledApp | undefined {
    return this.apps.get(id);
  }

  async put(app: InstalledApp): Promise<InstalledApp> {
    this.apps.set(app.id, app);
    await this.flush();
    return app;
  }

  async update(id: string, patch: Partial<Omit<InstalledApp, "id">>): Promise<InstalledApp> {
    const current = this.apps.get(id);
    if (!current) throw new Error(`App "${id}" is not installed.`);
    const next: InstalledApp = { ...current, ...patch, id };
    this.apps.set(id, next);
    await this.flush();
    return next;
  }

  async delete(id: string): Promise<void> {
    if (!this.apps.delete(id)) return;
    await this.flush();
  }

  /** Match saved state against Docker; containers that vanished (or cannot be inspected) become `failed`. */
  async reconcile(docker: DockerDriver): Promise<void> {
    let dirty = false;
    for (const app of this.apps.values()) {
      let info: ContainerInfo | undefined;
      let failure = MISSING;
      if (app.containerId) {
        try {
          info = await docker.inspect(app.containerId);
        } catch (error) {
          failure = error instanceof Error ? error.message : MISSING;
        }
      }
      if (!info) {
        if (app.status === "failed" && app.error === failure) continue;
        this.apps.set(app.id, { ...app, status: "failed", error: failure });
        dirty = true;
      } else if (info.running !== (app.status === "running")) {
        this.apps.set(app.id, info.running ? { ...app, status: "running", error: undefined } : { ...app, status: "stopped" });
        dirty = true;
      }
    }
    if (dirty) await this.flush();
  }

  private flush(): Promise<void> {
    const body = JSON.stringify({ apps: [...this.apps.values()] }, null, 2) + "\n";
    const file = this.file;
    this.writing = this.writing.catch(() => {}).then(async () => {
      await mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, body, { mode: 0o600 });
      await rename(tmp, file);
    });
    return this.writing;
  }
}

export const MISSING = "Container is missing.";
