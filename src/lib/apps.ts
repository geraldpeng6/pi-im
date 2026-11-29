import { api } from "@app/lib/api";
import type { PluginSummary } from "@app/lib/plugin";

export type AppStatus = "installing" | "running" | "stopped" | "failed";

export interface AppText {
  en: string;
  zh: string;
}

/** One row of `apps/catalog.json`, plus the local install state when present. */
export interface CatalogApp {
  id: string;
  name: AppText;
  description: AppText;
  /** Optional icon URL, relative to the app UI or absolute. */
  icon?: string;
  image?: string;
  containerPort?: number;
  installed?: InstalledApp;
}

export interface InstalledApp {
  id: string;
  status: AppStatus;
  port: number;
  /** Present on catalog rows; the client still builds its own URL. */
  url?: string;
  error?: string;
}

export interface AppFailure {
  id: string;
  code: string;
  message: string;
}

export interface AppList {
  apps: CatalogApp[];
  failures: AppFailure[];
}

export type AppCall<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } };

/** The server returns only a port; the browser builds the URL on its own hostname. */
export function appUiUrl(port: number): string {
  return `http://${location.hostname}:${port}`;
}

/** Wrap a catalog app as a page-layout plugin so the existing host can open it. */
export function appToPlugin(app: CatalogApp): PluginSummary | null {
  if (!app.installed) return null;
  return {
    id: app.id,
    version: 1,
    name: app.name,
    description: app.description,
    layout: "page",
    entry: "index.html",
    tools: [],
    uiUrl: appUiUrl(app.installed.port),
    external: true,
  };
}
export async function fetchApps(): Promise<AppList> {
  return api<AppList>("/v1/apps");
}

export function installApp(id: string): Promise<AppCall<InstalledApp>> {
  return appCall(`/v1/apps/${encodeURIComponent(id)}/install`, { method: "POST" });
}

export function startApp(id: string): Promise<AppCall<InstalledApp>> {
  return appCall(`/v1/apps/${encodeURIComponent(id)}/start`, { method: "POST" });
}

export function stopApp(id: string): Promise<AppCall<InstalledApp>> {
  return appCall(`/v1/apps/${encodeURIComponent(id)}/stop`, { method: "POST" });
}

export function deleteApp(id: string, removeData: boolean): Promise<AppCall<{ ok: true }>> {
  return call(`/v1/apps/${encodeURIComponent(id)}${removeData ? "?data=1" : ""}`, { method: "DELETE" });
}

export function fetchAppStatus(id: string): Promise<AppCall<InstalledApp>> {
  return appCall(`/v1/apps/${encodeURIComponent(id)}/status`);
}

export function fetchAppLogs(id: string, tail = 200): Promise<AppCall<string>> {
  return call<{ ok: true; logs: string }>(`/v1/apps/${encodeURIComponent(id)}/logs?tail=${tail}`).then((reply) =>
    reply.ok ? { ok: true, value: reply.value.logs } : reply,
  );
}

/** `{ ok: true, app }` routes; the app itself is what callers want. */
function appCall(path: string, init: RequestInit = {}): Promise<AppCall<InstalledApp>> {
  return call<{ ok: true; app: InstalledApp }>(path, init).then((reply) => (reply.ok ? { ok: true, value: reply.value.app } : reply));
}

/** Mutations resolve with an error instead of throwing; only list fetches reject. */
async function call<T>(path: string, init: RequestInit = {}): Promise<AppCall<T>> {
  try {
    return { ok: true, value: await api<T>(path, init) };
  } catch (error) {
    return { ok: false, error: { code: codeOf(error), message: (error as Error).message || "request failed" } };
  }
}

function codeOf(error: unknown): string {
  const status = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 0;
  switch (status) {
    case 404:
      return "not_found";
    case 408:
      return "timeout";
    case 409:
      return "installed";
    default:
      return "docker";
  }
}
