import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const LIMIT = 500;
const MAX_NOTES = 500;
const queues = new Map();

/** Serialize read-modify-write per data directory. */
function locked(dataDir, run) {
  const previous = queues.get(dataDir) ?? Promise.resolve();
  const next = previous.then(run, run);
  queues.set(dataDir, next.catch(() => {}));
  return next;
}

async function read(dataDir) {
  try {
    const parsed = JSON.parse(await readFile(path.join(dataDir, "notes.json"), "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((note) => note && typeof note.id === "string" && typeof note.text === "string" && typeof note.at === "number");
  } catch {
    return [];
  }
}

async function write(dataDir, notes) {
  const file = path.join(dataDir, "notes.json");
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(notes, null, 2) + "\n", { mode: 0o600 });
  await rename(tmp, file);
}

export default {
  async add({ text } = {}, { dataDir }) {
    const value = typeof text === "string" ? text.trim() : "";
    if (!value) throw new Error("text is required");
    if (value.length > LIMIT) throw new Error(`note is longer than ${LIMIT} characters`);
    return locked(dataDir, async () => {
      const notes = await read(dataDir);
      const note = { id: randomUUID().slice(0, 8), text: value, at: Date.now() };
      notes.unshift(note);
      await write(dataDir, notes.slice(0, MAX_NOTES));
      return { text: `Added note ${note.id}: ${note.text}`, details: { note } };
    });
  },

  async list(_args, { dataDir }) {
    const notes = (await read(dataDir)).slice(0, 100);
    return {
      text: notes.length ? notes.map((note) => `- ${note.id} (${new Date(note.at).toISOString()}): ${note.text}`).join("\n") : "No notes yet.",
      details: { notes },
    };
  },

  async delete({ id } = {}, { dataDir }) {
    return locked(dataDir, async () => {
      const notes = await read(dataDir);
      const note = notes.find((entry) => entry.id === id);
      if (!note) throw new Error(`no note with id "${id}"`);
      await write(dataDir, notes.filter((entry) => entry.id !== id));
      return { text: `Deleted note ${note.id}.`, details: { note } };
    });
  },
};
