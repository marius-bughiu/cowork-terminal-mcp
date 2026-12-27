import { randomUUID } from "node:crypto";
import fs, { constants as flags } from "node:fs";
import path from "node:path";
import timers from "node:timers/promises";
import { z } from "zod";

const MAX_BYTES = 16 * 1024;
const record = z
  .object({
    timestamp: z.string().datetime(),
    requestId: z.string().uuid(),
    outcome: z.enum(["success", "failure", "timeout"]),
    exitCode: z.number().int().nullable(),
    durationMs: z.number().int().nonnegative(),
    timedOut: z.boolean(),
  })
  .strict();

function requireSafe(condition: boolean): void {
  if (!condition) throw new Error("Cannot safely write audit log");
}

function privateDirectory(home: string): string {
  requireSafe(process.platform === "darwin" || process.platform === "linux");
  const uid = process.geteuid!();
  const parent = fs.lstatSync(home);
  requireSafe(parent.isDirectory() && parent.uid === uid && (parent.mode & 0o022) === 0);

  const directory = path.join(home, ".cowork-terminal-mcp.audit");
  try {
    fs.mkdirSync(directory, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const stat = fs.lstatSync(directory);
  requireSafe(stat.isDirectory() && stat.uid === uid && (stat.mode & 0o7777) === 0o700);
  return directory;
}

function privateFile(stat: fs.Stats): boolean {
  return (
    stat.isFile() &&
    stat.uid === process.geteuid!() &&
    stat.nlink === 1 &&
    (stat.mode & 0o7777) === 0o600
  );
}

function sameFile(file: string, opened: fs.Stats, size?: number): boolean {
  const current = fs.lstatSync(file);
  return (
    current.dev === opened.dev &&
    current.ino === opened.ino &&
    privateFile(current) &&
    (size === undefined || current.size === size)
  );
}

// Only reuse our own single-link, private files. Check the opened inode and
// the complete, bounded JSONL before appending or pruning a generation.
function withLog<T>(file: string, use: (fd: number, size: number) => T): T {
  const before = fs.lstatSync(file);
  requireSafe(privateFile(before));
  const fd = fs.openSync(file, flags.O_RDWR | flags.O_APPEND | flags.O_NOFOLLOW | flags.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    requireSafe(stat.dev === before.dev && stat.ino === before.ino && privateFile(stat));
    requireSafe(stat.size > 0 && stat.size <= MAX_BYTES);
    const data = Buffer.alloc(stat.size);
    requireSafe(fs.readSync(fd, data) === data.length);
    const lines = data.toString("utf8").split("\n");
    requireSafe(lines.pop() === "");
    for (const [index, line] of lines.entries()) {
      const entry = record.parse(JSON.parse(line));
      requireSafe(JSON.stringify(entry) === line);
      if (index === 0) requireSafe(file.endsWith(`-${entry.requestId}.jsonl`));
    }
    requireSafe(sameFile(file, stat, stat.size));
    return use(fd, stat.size);
  } finally {
    fs.closeSync(fd);
  }
}

// Never rename over a destination or discard history before writing the new line.
function createLog(file: string, line: Buffer, oldest?: string): void {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    const created = fs.fstatSync(fd);
    requireSafe(privateFile(created) && created.size === 0);
    try {
      fs.writeFileSync(fd, line);
      requireSafe(sameFile(file, created, line.length));
      if (oldest) withLog(oldest, () => fs.unlinkSync(oldest));
    } catch (error) {
      if (sameFile(file, created)) fs.unlinkSync(file);
      throw error;
    }
  } finally {
    fs.closeSync(fd);
  }
}

function append(directory: string, entry: z.infer<typeof record>): void {
  const line = Buffer.from(JSON.stringify(record.parse(entry)) + "\n");
  requireSafe(line.length <= MAX_BYTES);
  const logs = fs
    .readdirSync(directory)
    .filter((name) => /^[1-9]\d{0,14}-[a-f0-9-]{36}\.jsonl$/.test(name))
    .map((name) => ({ file: path.join(directory, name), number: parseInt(name, 10) }))
    .sort((a, b) => a.number - b.number);
  requireSafe(logs.length <= 2);
  if (logs.length === 2) requireSafe(logs[1].number === logs[0].number + 1);
  const active = logs.at(-1);
  if (active) {
    const written = withLog(active.file, (fd, size) => {
      if (size + line.length > MAX_BYTES) return false;
      fs.writeFileSync(fd, line);
      return true;
    });
    if (written) return;
  }

  const number = (active?.number ?? 0) + 1;
  requireSafe(number < 1e15);
  const file = path.join(directory, `${number}-${entry.requestId}.jsonl`);
  createLog(file, line, logs.at(-2)?.file);
}

async function writeRecord(home: string, entry: z.infer<typeof record>): Promise<void> {
  // One short critical section across all servers sharing this home. Never
  // take over a lock, even if its owner may have crashed.
  for (let attempt = 0; ; attempt++) {
    const directory = privateDirectory(home);
    const lock = path.join(directory, ".lock");
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= 5) throw error;
      await timers.setTimeout(10);
      continue;
    }
    try {
      return append(directory, entry);
    } finally {
      fs.rmdirSync(lock);
    }
  }
}

export function startAudit(home: string) {
  if (process.env.COWORK_TERMINAL_MCP_AUDIT !== "1") return;
  const start = performance.now();
  return async (exitCode: number | null, timedOut: boolean) => {
    try {
      await writeRecord(home, {
        timestamp: new Date(Date.now()).toISOString(),
        requestId: randomUUID(),
        outcome: timedOut ? "timeout" : exitCode === 0 ? "success" : "failure",
        exitCode,
        durationMs: Math.round(performance.now() - start),
        timedOut,
      });
    } catch {
      console.error("Warning: local audit log unavailable.");
    }
  };
}
