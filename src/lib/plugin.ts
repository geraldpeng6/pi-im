import { api } from "@app/lib/api";

export type PluginLayout = "sheet" | "page";

export interface PluginText {
  en: string;
  zh: string;
}

export interface PluginToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface PluginManifest {
  id: string;
  version: number;
  name: PluginText;
  description: PluginText;
  icon?: string;
  layout: PluginLayout;
  entry: string;
  tools: PluginToolSpec[];
}

export interface PluginSummary extends PluginManifest {
  /** Docker-backed app UI: no bridge, own origin, longer load window. */
  external?: boolean;
  uiUrl: string;
}

export interface PluginFailure {
  id: string;
  code: string;
  message: string;
}

export interface PluginList {
  plugins: PluginSummary[];
  failures: PluginFailure[];
}

export type PluginCall =
  | { ok: true; text: string; details?: Record<string, unknown> }
  | { ok: false; error: { code: string; message: string } };

export async function fetchPlugins(): Promise<PluginList> {
  return api<PluginList>("/v1/plugins");
}

/** Run a plugin tool through the server. Never throws for a tool failure; only transport and auth errors reject. */
export async function callPluginTool(pluginId: string, tool: string, args: Record<string, unknown>, lang: "en" | "zh"): Promise<PluginCall> {
  try {
    return await api<PluginCall>(`/v1/plugins/${encodeURIComponent(pluginId)}/call/${encodeURIComponent(tool)}`, {
      method: "POST",
      body: JSON.stringify({ args, lang }),
    });
  } catch (error) {
    return { ok: false, error: { code: "request", message: (error as Error).message } };
  }
}

/** Tools a plugin contributes are exposed to the agent as `plugin__<id>__<name>`. */
export function pluginToolName(pluginId: string, tool: string): string {
  return `plugin__${pluginId}__${tool}`;
}

/** `details.plugin` carried by plugin tool results, when the chat should open a panel. */
export function pluginFromDetails(details: unknown): { id: string; layout?: PluginLayout } | undefined {
  if (!details || typeof details !== "object" || !("plugin" in details)) return undefined;
  const plugin = details.plugin;
  if (!plugin || typeof plugin !== "object" || !("id" in plugin) || typeof plugin.id !== "string") return undefined;
  const layout = "layout" in plugin ? plugin.layout : undefined;
  return { id: plugin.id, ...(layout === "sheet" || layout === "page" ? { layout } : {}) };
}
