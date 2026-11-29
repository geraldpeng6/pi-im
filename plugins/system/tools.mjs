import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);

function bytes(value) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function duration(seconds) {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m`;
}

async function disk() {
  const args = process.platform === "darwin" ? ["-k", "/"] : ["-kP", "/"];
  const { stdout } = await run("df", args, { timeout: 5000 });
  const line = stdout.trim().split("\n").at(-1) ?? "";
  const parts = line.split(/\s+/);
  const total = Number(parts[1]) * 1024;
  const used = Number(parts[2]) * 1024;
  const free = Number(parts[3]) * 1024;
  if (!Number.isFinite(total) || total === 0) return undefined;
  return { total, used, free, percent: Math.round((used / total) * 100) };
}

export default {
  async status() {
    const total = os.totalmem();
    const free = os.freemem();
    const used = total - free;
    const uptime = os.uptime();
    const load = os.loadavg()[0] ?? 0;
    const root = await disk().catch(() => undefined);
    const memory = { total, used, free, percent: Math.round((used / total) * 100) };

    const lines = [
      `host: ${os.hostname()} (${os.platform()} ${os.release()}, ${os.arch()})`,
      `uptime: ${duration(uptime)}`,
      `load (1m): ${load.toFixed(2)} of ${os.cpus().length} cpus`,
      `memory: ${bytes(used)} used of ${bytes(total)} (${memory.percent}%)`,
    ];
    if (root) lines.push(`disk /: ${bytes(root.used)} used of ${bytes(root.total)} (${root.percent}%, ${bytes(root.free)} free)`);
    else lines.push("disk /: unavailable");

    return { text: lines.join("\n"), details: { host: os.hostname(), platform: os.platform(), uptime, load, cpus: os.cpus().length, memory, disk: root } };
  },
};
