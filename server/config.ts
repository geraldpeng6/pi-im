import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const DATA_DIR = process.env.IM_DATA_DIR ?? path.join(ROOT, "data");
export const WORK_DIR = process.env.IM_WORK_DIR ?? path.join(os.homedir(), "im-work");
export const PORT = Number(process.env.IM_PORT ?? 8791);
export const HOST = process.env.IM_HOST ?? "127.0.0.1";

export const MAGPIE_BASE = (process.env.MAGPIE_BASE_URL ?? "http://127.0.0.1:3425/v1").replace(/\/+$/, "");
export const MODEL_ID = process.env.IM_MODEL ?? "group/main";
export const MODEL_PROVIDER = "magpie";

mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(WORK_DIR, { recursive: true });

export const AUTH_MODE: "token" | "none" = process.env.IM_AUTH === "none" ? "none" : "token";

export const TOKEN = (() => {
  if (AUTH_MODE === "none") return "";
  if (process.env.IM_TOKEN) return process.env.IM_TOKEN;
  const file = path.join(DATA_DIR, "token");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  const token = randomBytes(24).toString("base64url");
  writeFileSync(file, token + "\n", { mode: 0o600 });
  return token;
})();

export const THREADS_FILE = path.join(DATA_DIR, "threads.json");
export const MARKS_FILE = path.join(DATA_DIR, "marks.json");
export const DB_FILE = path.join(DATA_DIR, "pi.sqlite");

export const APPS_CATALOG_FILE = process.env.IM_APPS_CATALOG ?? path.join(ROOT, "apps", "catalog.json");
export const APPS_FILE = path.join(DATA_DIR, "apps.json");
export const APP_PORT_BASE = (() => {
  const base = Number(process.env.IM_APP_PORT_BASE ?? 9100);
  return Number.isInteger(base) && base > 0 && base <= 65_436 ? base : 9100;
})();
