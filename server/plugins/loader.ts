import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { JsonObject } from "@earendil-works/pi-durable";
import { compile } from "@earendil-works/pi-schema";
import { DATA_DIR, ROOT } from "../config.ts";

/** Where plugin directories live. `plugins/<id>/plugin.json` next to the app by default. */
export const PLUGINS_DIR = process.env.IM_PLUGINS_DIR ?? path.join(ROOT, "plugins");

/** Private, per-plugin data root (`data/plugins/<id>`), handed to handlers. */
export const PLUGIN_DATA_ROOT = path.join(DATA_DIR, "plugins");

const ID_RE = /^[a-z][a-z0-9-]{1,32}$/;
const TOOL_RE = /^[a-z][a-z0-9_]{0,32}$/;
const LAYOUTS = ["sheet", "page"] as const;
const MANIFEST = "plugin.json";
const TOOLS_FILE = "tools.mjs";
const HANDLER_TIMEOUT_MS = 20_000;

export type Layout = (typeof LAYOUTS)[number];
export type PluginErrorCode = "id" | "manifest" | "entry" | "layout" | "tools" | "handler";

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
  layout: Layout;
  entry: string;
  tools: PluginToolSpec[];
}

export interface Plugin extends PluginManifest {
  /** Absolute plugin directory. */
  dir: string;
  /** Absolute tools.mjs path when the plugin has handlers. */
  toolsFile?: string;
}

export interface PluginSummary extends PluginManifest {
  uiUrl: string;
}

export interface ToolHandlerResult {
  text: string;
  details?: JsonObject;
}

export interface ToolHandlerContext {
  dataDir: string;
  lang: "en" | "zh";
}

export type ToolHandler = (args: Record<string, unknown>, context: ToolHandlerContext) => Promise<ToolHandlerResult> | ToolHandlerResult;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject };
}

export class PluginError extends Error {
  constructor(
    public code: PluginErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PluginError";
  }
}

function bad(code: PluginErrorCode, message: string): never {
  throw new PluginError(code, message);
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) bad("manifest", `${field} must be a non-empty string`);
  return value.trim();
}

function localized(value: unknown, field: string): PluginText {
  if (!value || typeof value !== "object" || Array.isArray(value)) bad("manifest", `${field} must be { en, zh }`);
  const record = value as Record<string, unknown>;
  return { en: text(record.en, `${field}.en`), zh: text(record.zh, `${field}.zh`) };
}

/** A relative, slash-separated path that stays under its plugin directory. */
function filePath(value: unknown, field: string): string {
  const raw = text(value, field).replace(/\\/g, "/");
  if (raw.includes("\0")) bad("manifest", `${field} contains a NUL byte`);
  if (path.posix.isAbsolute(raw)) bad("manifest", `${field} must be relative`);
  const normalized = path.posix.normalize(raw);
  if (normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    bad("manifest", `${field} must stay inside the plugin directory`);
  }
  return normalized;
}

/**
 * Validate one manifest value. Pure: no filesystem access beyond `id` (the
 * directory name the manifest must match). Throws `PluginError`.
 */
export function parseManifest(raw: unknown, id: string): PluginManifest {
  if (!ID_RE.test(id)) throw new PluginError("id", `invalid plugin id "${id}" (expected /^[a-z][a-z0-9-]{1,32}$/)`);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad("manifest", "plugin.json must be an object");
  const value = raw as Record<string, unknown>;
  const declaredId = text(value.id, "id");
  if (declaredId !== id) bad("id", `manifest id "${declaredId}" does not match directory "${id}"`);

  const version = value.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) bad("manifest", "version must be an integer >= 1");

  const layout = value.layout ?? "sheet";
  if (typeof layout !== "string" || !(LAYOUTS as readonly string[]).includes(layout)) bad("layout", `layout must be ${LAYOUTS.join(" or ")}`);

  const tools: PluginToolSpec[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(value.tools)) bad("tools", "tools must be an array");
  for (const [index, entry] of value.tools.entries()) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) bad("tools", `tools[${index}] must be an object`);
    const tool = entry as Record<string, unknown>;
    const name = text(tool.name, `tools[${index}].name`);
    if (!TOOL_RE.test(name)) bad("tools", `invalid tool name "${name}" (expected /^[a-z][a-z0-9_]{0,32}$/)`);
    if (seen.has(name)) bad("tools", `duplicate tool name "${name}"`);
    seen.add(name);
    const parameters = tool.parameters;
    if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) bad("tools", `tools[${index}].parameters must be a JSON schema object`);
    tools.push({ name, description: text(tool.description, `tools[${index}].description`), parameters: parameters as Record<string, unknown> });
  }

  return {
    id,
    version,
    name: localized(value.name, "name"),
    description: localized(value.description, "description"),
    icon: value.icon === undefined ? undefined : filePath(value.icon, "icon"),
    layout: layout as Layout,
    entry: filePath(value.entry, "entry"),
    tools,
  };
}

async function inside(dir: string, candidate: string, code: "entry" | "manifest"): Promise<string> {
  let real: string;
  let root: string;
  try {
    [real, root] = await Promise.all([realpath(candidate), realpath(dir)]);
  } catch {
    return bad(code, `${path.basename(candidate)} does not exist`);
  }
  const relative = path.relative(root, real);
  if (relative.startsWith("..") || path.isAbsolute(relative)) bad(code, `${path.basename(candidate)} escapes the plugin directory`);
  return real;
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Load and validate one plugin directory. Returns `undefined` when it does not exist. */
export async function loadPlugin(id: string): Promise<Plugin | undefined> {
  if (!ID_RE.test(id)) throw new PluginError("id", `invalid plugin id "${id}"`);
  const dir = path.join(PLUGINS_DIR, id);
  if (!existsSync(dir)) return undefined;
  if (!isFile(path.join(dir, MANIFEST))) throw new PluginError("manifest", `plugins/${id}/plugin.json is missing`);

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path.join(dir, MANIFEST), "utf8"));
  } catch (error) {
    throw new PluginError("manifest", `plugins/${id}/plugin.json is not valid JSON: ${(error as Error).message}`);
  }
  const manifest = parseManifest(raw, id);
  for (const spec of manifest.tools) {
    try {
      compile(spec.parameters);
    } catch (error) {
      throw new PluginError("tools", `tool "${spec.name}" has an invalid parameters schema: ${(error as Error).message}`);
    }
  }

  await inside(dir, path.join(dir, manifest.entry), "entry");
  if (!isFile(path.join(dir, manifest.entry))) throw new PluginError("entry", `entry "${manifest.entry}" is not a file`);
  if (manifest.icon !== undefined) await inside(dir, path.join(dir, manifest.icon), "entry");

  const toolsFile = path.join(dir, TOOLS_FILE);
  const result: Plugin = { ...manifest, dir };
  if (existsSync(toolsFile)) {
    await inside(dir, toolsFile, "manifest");
    if (!isFile(toolsFile)) throw new PluginError("manifest", `${TOOLS_FILE} is not a file`);
    result.toolsFile = toolsFile;
  }
  return result;
}

export interface PluginFailure {
  id: string;
  code: PluginErrorCode;
  message: string;
}

/** Every valid plugin, sorted by id. Broken directories are skipped and reported. */
export async function listPlugins(): Promise<{ plugins: Plugin[]; failures: PluginFailure[] }> {
  const plugins: Plugin[] = [];
  const failures: PluginFailure[] = [];
  let names: string[] = [];
  try {
    names = (await readdir(PLUGINS_DIR, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch {
    return { plugins, failures };
  }
  names.sort();
  for (const name of names) {
    try {
      const plugin = await loadPlugin(name);
      if (plugin) plugins.push(plugin);
    } catch (error) {
      const failure = error instanceof PluginError ? error : new PluginError("manifest", (error as Error).message);
      failures.push({ id: name, code: failure.code, message: failure.message });
    }
  }
  return { plugins, failures };
}

export function summarize(plugin: Plugin | PluginManifest): PluginSummary {
  const { id, version, name, description, icon, layout, entry, tools } = plugin;
  return { id, version, name, description, ...(icon === undefined ? {} : { icon }), layout, entry, tools, uiUrl: `/plugins/${id}/${entry}` };
}

export async function pluginDataDir(id: string): Promise<string> {
  const dir = path.join(PLUGIN_DATA_ROOT, id);
  await mkdir(dir, { recursive: true });
  return dir;
}

/** Import a plugin's handlers, validating the default export. */
export async function loadHandlers(plugin: Plugin): Promise<Map<string, ToolHandler>> {
  const handlers = new Map<string, ToolHandler>();
  if (!plugin.toolsFile) return handlers;
  // The handler module is chosen at runtime from a plugin directory; a mtime query busts the module cache.
  const stamp = statSync(plugin.toolsFile).mtimeMs;
  const module = (await import(`${pathToFileURL(plugin.toolsFile).href}?v=${stamp}`)) as { default?: unknown };
  const exported = module.default;
  if (typeof exported === "function") {
    handlers.set("*", exported as ToolHandler);
    return handlers;
  }
  if (!exported || typeof exported !== "object" || Array.isArray(exported)) {
    throw new PluginError("handler", `${TOOLS_FILE} must default-export an object mapping tool names to functions`);
  }
  for (const [name, handler] of Object.entries(exported as Record<string, unknown>)) {
    if (typeof handler !== "function") throw new PluginError("handler", `${TOOLS_FILE} handler "${name}" is not a function`);
    handlers.set(name, handler as ToolHandler);
  }
  return handlers;
}

/** Run one manifest-declared tool through its handler. */
export async function callPluginTool(
  plugin: Plugin,
  tool: string,
  args: Record<string, unknown>,
  context: ToolHandlerContext,
): Promise<ToolHandlerResult> {
  const spec = plugin.tools.find((entry) => entry.name === tool);
  if (!spec) throw new PluginError("tools", `plugin "${plugin.id}" has no tool "${tool}"`);
  const handlers = await loadHandlers(plugin);
  const handler = handlers.get(tool) ?? handlers.get("*");
  if (!handler) throw new PluginError("handler", `plugin "${plugin.id}" has no handler for "${tool}"`);

  const timeout = deferred<never>();
  const timer = setTimeout(() => timeout.reject(new PluginError("handler", `tool "${tool}" timed out after ${HANDLER_TIMEOUT_MS}ms`)), HANDLER_TIMEOUT_MS);
  let result: ToolHandlerResult;
  try {
    result = await Promise.race([Promise.resolve(handler(args, context)), timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
  if (!result || typeof result !== "object") throw new PluginError("handler", `tool "${tool}" returned no result`);
  const value = result as Partial<ToolHandlerResult>;
  if (typeof value.text !== "string") throw new PluginError("handler", `tool "${tool}" must return { text }`);
  const details = value.details && typeof value.details === "object" && !Array.isArray(value.details) ? (value.details as JsonObject) : undefined;
  return { text: value.text, ...(details ? { details } : {}) };
}
