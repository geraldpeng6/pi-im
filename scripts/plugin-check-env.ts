import { cpSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Must run before anything imports server/config.ts, which reads both variables once.
const scratch = mkdtempSync(path.join(os.tmpdir(), "pi-plugins-"));
for (const id of ["clock", "notes", "system"]) {
  cpSync(path.resolve(import.meta.dirname, "..", "plugins", id), path.join(scratch, id), { recursive: true });
}
process.env.IM_PLUGINS_DIR = scratch;
process.env.IM_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "pi-plugin-check-"));
