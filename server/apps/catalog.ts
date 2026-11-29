import { readFile } from "node:fs/promises";
import { APPS_CATALOG_FILE } from "../config.ts";
import { isRecord } from "./object.ts";

const ID_RE = /^[a-z][a-z0-9-]{1,32}$/;
const MAX_PORT = 65_535;

export interface AppText {
  en: string;
  zh: string;
}

export interface AppResource {
  memoryMb?: number;
}

export interface AppSpec {
  id: string;
  name: AppText;
  description: AppText;
  image: string;
  containerPort: number;
  env?: Record<string, string>;
  volume?: string;
  resource?: AppResource;
}

export interface CatalogFailure {
  id: string;
  message: string;
}

export interface Catalog {
  apps: AppSpec[];
  failures: CatalogFailure[];
}



function text(value: unknown, field: string): AppText {
  if (!isRecord(value)) throw new Error(`"${field}" must be an object with en and zh.`);
  const en = value.en;
  const zh = value.zh;
  if (typeof en !== "string" || !en.trim()) throw new Error(`"${field}.en" must be a non-empty string.`);
  if (typeof zh !== "string" || !zh.trim()) throw new Error(`"${field}.zh" must be a non-empty string.`);
  return { en: en.trim(), zh: zh.trim() };
}

function parseEntry(value: unknown): AppSpec {
  if (!isRecord(value)) throw new Error("Entry must be an object.");
  const id = value.id;
  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error(`"id" must match ${ID_RE}.`);
  const entry: AppSpec = {
    id,
    name: text(value.name, "name"),
    description: text(value.description, "description"),
    image: "",
    containerPort: 0,
  };

  if (typeof value.image !== "string" || !value.image.trim() || /\s/.test(value.image)) {
    throw new Error(`"image" must be a single, non-empty image reference.`);
  }
  entry.image = value.image.trim();

  if (typeof value.containerPort !== "number" || !Number.isInteger(value.containerPort) || value.containerPort < 1 || value.containerPort > MAX_PORT) {
    throw new Error(`"containerPort" must be an integer from 1 to ${MAX_PORT}.`);
  }
  entry.containerPort = value.containerPort;

  if (value.env !== undefined) {
    if (!isRecord(value.env)) throw new Error(`"env" must be an object of strings.`);
    const env: Record<string, string> = {};
    for (const [key, item] of Object.entries(value.env)) {
      if (!key || /[=\s]/.test(key)) throw new Error(`"env" key "${key}" is invalid.`);
      if (typeof item !== "string") throw new Error(`"env.${key}" must be a string.`);
      env[key] = item;
    }
    entry.env = env;
  }

  if (value.volume !== undefined) {
    if (typeof value.volume !== "string" || !value.volume.startsWith("/") || /\s/.test(value.volume)) {
      throw new Error(`"volume" must be an absolute container path.`);
    }
    entry.volume = value.volume;
  }

  if (value.resource !== undefined) {
    if (!isRecord(value.resource)) throw new Error(`"resource" must be an object.`);
    if (value.resource.memoryMb !== undefined) {
      const memoryMb = value.resource.memoryMb;
      if (typeof memoryMb !== "number" || !Number.isInteger(memoryMb) || memoryMb < 1) {
        throw new Error(`"resource.memoryMb" must be a positive integer.`);
      }
      entry.resource = { memoryMb };
    } else {
      entry.resource = {};
    }
  }

  return entry;
}

/** Read and validate the catalog. A broken file or entry lands in `failures` instead of throwing. */
export async function loadCatalog(file = APPS_CATALOG_FILE): Promise<Catalog> {
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    return { apps: [], failures: [{ id: "catalog", message: `Cannot read ${file}: ${(error as Error).message}` }] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { apps: [], failures: [{ id: "catalog", message: `Invalid JSON: ${(error as Error).message}` }] };
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.apps)) {
    return { apps: [], failures: [{ id: "catalog", message: `Expected an object with an "apps" array.` }] };
  }

  const apps: AppSpec[] = [];
  const failures: CatalogFailure[] = [];
  parsed.apps.forEach((value: unknown, index: number) => {
    const id = isRecord(value) && typeof value.id === "string" ? value.id : `#${index}`;
    try {
      const entry = parseEntry(value);
      if (apps.some((app) => app.id === entry.id)) throw new Error(`Duplicate id "${entry.id}".`);
      apps.push(entry);
    } catch (error) {
      failures.push({ id, message: (error as Error).message });
    }
  });

  return { apps, failures };
}
