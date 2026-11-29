import { readFile } from "node:fs/promises";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import { compile } from "@earendil-works/pi-schema";
import { callPluginTool, loadPlugin, listPlugins, pluginDataDir, PluginError, PLUGINS_DIR, summarize } from "./loader.ts";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  ico: "image/x-icon",
  woff2: "font/woff2",
  woff: "font/woff",
  txt: "text/plain; charset=utf-8",
};

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ ok: false, error: { code, message } });
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** `/plugins/<id>/<file…>` names are decoded once by Express; decode a second time only when needed. */
function fileName(raw: string): string {
  let name = raw;
  if (name.includes("%")) {
    try {
      name = decodeURIComponent(name);
    } catch {
      /* keep the raw name */
    }
  }
  return name.replace(/\\/g, "/");
}

async function pluginPage(req: Request, res: Response) {
  const id = String(req.params[0] ?? "");
  const name = fileName(String(req.params[1] ?? ""));
  if (!name || name.includes("\0")) return fail(res, 404, "not_found", "No such file.");
  const plugin = await loadPlugin(id).catch(() => undefined);
  if (!plugin) return fail(res, 404, "not_found", `Unknown plugin "${id}".`);

  const dir = path.resolve(plugin.dir);
  const file = path.resolve(dir, name);
  if (file !== dir && !file.startsWith(dir + path.sep)) return fail(res, 404, "not_found", "File escapes the plugin directory.");
  let body: Buffer;
  try {
    body = await readFile(file);
  } catch {
    return fail(res, 404, "not_found", "No such file.");
  }

  const ext = path.extname(file).slice(1).toLowerCase();
  res.setHeader("Content-Type", TYPES[ext] ?? "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-cache");
  res.send(body);
}

/** Mount on the Express app after the JSON body parser; guards `/v1/plugins` itself. */
export function pluginsRouter(): Router {
  const router = Router();

  router.get("/v1/plugins", async (_req, res, next) => {
    try {
      const { plugins, failures } = await listPlugins();
      res.json({ plugins: plugins.map(summarize), failures });
    } catch (error) {
      next(error);
    }
  });

  router.post("/v1/plugins/:id/call/:tool", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "");
      const tool = String(req.params.tool ?? "");
      const body = asObject(req.body) ?? {};
      const input = asObject(body.args) ?? {};
      const lang = body.lang === "zh" ? "zh" : "en";

      const plugin = await loadPlugin(id).catch((error: unknown) => {
        if (error instanceof PluginError) return undefined;
        throw error;
      });
      if (!plugin) return fail(res, 404, "not_found", `Unknown plugin "${id}".`);
      const spec = plugin.tools.find((entry) => entry.name === tool);
      if (!spec) return fail(res, 404, "unknown_tool", `Plugin "${id}" has no tool "${tool}".`);

      const checked = compile(spec.parameters).validate(input);
      if (!checked.ok) {
        const detail = checked.errors.map((error) => `${error.path || "(root)"}: ${error.message}`).join("; ");
        return fail(res, 400, "invalid_args", detail || "Invalid arguments.");
      }
      const args = asObject(checked.value) ?? {};

      const dataDir = await pluginDataDir(id);
      try {
        const result = await callPluginTool(plugin, tool, args, { dataDir, lang });
        res.json({ ok: true, text: result.text, ...(result.details ? { details: result.details } : {}) });
      } catch (error) {
        if (error instanceof PluginError) return fail(res, 400, error.code, error.message);
        return fail(res, 500, "handler", (error as Error).message);
      }
    } catch (error) {
      next(error);
    }
  });

  // `/plugins/<id>/<file>`, path-to-regexp wildcards are awkward across versions, so use a regex.
  router.get(/^\/plugins\/([^/]+)\/(.+)$/, (req: Request, res: Response, next: NextFunction) => {
    void pluginPage(req, res).catch(next);
  });

  return router;
}

export { PLUGINS_DIR };
