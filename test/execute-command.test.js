import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, mock, test } from "node:test";
import { setImmediate } from "node:timers";
import timers from "node:timers/promises";
import { URL } from "node:url";
import { registerExecuteCommand } from "../dist/tools/execute-command.js";

const demoMessage = "MCP-OK";
function fakeChild({ stdout = demoMessage, stderr = "", code = 0, error } = {}) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  setImmediate(() => {
    child.stdout.emit("data", Buffer.from(stdout));
    child.stderr.emit("data", Buffer.from(stderr));
    if (error) child.emit("error", error);
    child.emit("close", code);
  });
  return child;
}
const spawn = mock.method(childProcess, "spawn", () => fakeChild());
// Keep the tool's named import of spawn bound to the mock for the entire suite.
syncBuiltinESMExports();
after(() => {
  mock.restoreAll();
  syncBuiltinESMExports();
});

function fixture(t, audit) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cowork-terminal-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, "homedir", () => home);
  const env = process.env;
  process.env = { HOME: home, USERPROFILE: home };
  if (audit !== undefined) process.env.COWORK_TERMINAL_MCP_AUDIT = audit;
  t.after(() => {
    process.env = env;
  });
  t.mock.method(Date, "now", () => Date.UTC(2026, 0, 2));
  t.mock.method(globalThis, "setTimeout", () => undefined);
  let time = 0;
  t.mock.method(performance, "now", () => (time += 12));
  spawn.mock.resetCalls();

  let call;
  registerExecuteCommand({
    tool(name, _description, _schema, handler) {
      assert.equal(name, "execute_command");
      call = handler;
    },
  });
  return {
    home,
    directory: path.join(home, ".cowork-terminal-mcp.audit"),
    marker: path.join(home, ".cowork-terminal-mcp.disabled"),
    run: (args) => call({ command: "synthetic-input", timeout: 1000, ...args }),
  };
}

function assertRefused(result, reason = "Execution disabled") {
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(result.isError, true);
  assert.ok(result.content[0].text.includes(reason));
  assert.match(result.content[0].text, /\.cowork-terminal-mcp\.disabled/);
  assert.match(result.content[0].text, /re-enable.*locally/i);
}

test("the README demo respects the marker and returns the documented result", async (t) => {
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const demo = readme.match(/^### Verify the demo\r?\n[\s\S]*?(?=^#)/m);
  assert.ok(demo, "Missing first-run demo in README.md");
  const examples = Array.from(demo[0].matchAll(/^```json\r?\n([\s\S]*?)^```/gm), (match) =>
    JSON.parse(match[1]),
  );
  assert.equal(examples.length, 2, "Expected one demo request and one result");
  const [request, expected] = examples;
  assert.deepEqual(request, { command: `printf '${demoMessage}'` });

  const { marker, run } = fixture(t);
  fs.writeFileSync(marker, "");
  assertRefused(await run(request));
  fs.unlinkSync(marker);
  const result = await run(request);
  assert.equal(spawn.mock.callCount(), 1);
  assert.deepEqual(spawn.mock.calls[0].arguments[1], ["-c", request.command]);
  assert.ok(!result.isError);
  assert.deepEqual(JSON.parse(result.content[0].text), expected);
});

test("the same handler observes creation and removal on the next call", async (t) => {
  const { home, marker, run } = fixture(t);
  const result = await run();
  assert.equal(spawn.mock.callCount(), 1);
  assert.equal(spawn.mock.calls[0].arguments[2].cwd, home);
  assert.deepEqual(JSON.parse(result.content[0].text), {
    stdout: demoMessage,
    stderr: "",
    exitCode: 0,
    timedOut: false,
  });

  spawn.mock.resetCalls();
  fs.writeFileSync(marker, "");
  assertRefused(await run());
  const other = path.join(home, "other");
  fs.mkdirSync(other);
  assertRefused(await run({ cwd: other, env: { HOME: other, USERPROFILE: other } }));

  fs.unlinkSync(marker);
  await run({ cwd: other, env: { SYNTHETIC: "value" } });
  assert.equal(spawn.mock.callCount(), 1);
  const options = spawn.mock.calls[0].arguments[2];
  assert.equal(options.cwd, other);
  assert.equal(options.env.SYNTHETIC, "value");
});

test("an existing marker directory also disables execution", async (t) => {
  const { marker, run } = fixture(t);
  fs.mkdirSync(marker);
  assertRefused(await run());
});

test("a dangling marker link also disables execution", async (t) => {
  const { home, marker, run } = fixture(t);
  const target = path.join(home, "target");
  fs.mkdirSync(target);
  fs.symlinkSync(target, marker, "junction");
  fs.rmdirSync(target);
  assertRefused(await run());
});

test("an unavailable server home blocks calls even with an explicit cwd", async (t) => {
  const { home, run } = fixture(t);
  fs.rmdirSync(home);
  assertRefused(await run({ cwd: os.tmpdir() }), "Execution blocked");
});

test("a marker lookup error refuses the call without exposing system details", async (t) => {
  const { marker, run } = fixture(t);
  const lstat = fs.lstatSync;
  const lookup = t.mock.method(fs, "lstatSync", (file, options) => {
    if (file === marker) throw Object.assign(new Error("synthetic details"), { code: "EACCES" });
    return lstat(file, options);
  });
  syncBuiltinESMExports();
  try {
    const result = await run();
    assertRefused(result, "Execution blocked");
    assert.doesNotMatch(result.content[0].text, /synthetic details/);
  } finally {
    lookup.mock.restore();
    syncBuiltinESMExports();
  }
});

const supportsAudit = process.platform === "darwin" || process.platform === "linux";
const warning = "Warning: local audit log unavailable.\n";

function diagnostics(t) {
  const stdout = t.mock.method(console, "log", () => {});
  const stderr = t.mock.method(process.stderr, "write", () => true);
  return (count = 0) => {
    assert.equal(stdout.mock.callCount(), 0);
    assert.deepEqual(
      stderr.mock.calls.map((call) => call.arguments[0]),
      Array(count).fill(warning),
    );
  };
}

test("logging is off by default and a request cannot enable it", async (t) => {
  const { home, run } = fixture(t);
  const check = diagnostics(t);
  await run({ env: { COWORK_TERMINAL_MCP_AUDIT: "1" } });
  process.env.COWORK_TERMINAL_MCP_AUDIT = "true";
  await run();
  assert.equal(spawn.mock.callCount(), 2);
  assert.deepEqual(fs.readdirSync(home), []);
  check();
});

test("the off switch still prevents execution before auditing", async (t) => {
  const { marker, directory, run } = fixture(t, "1");
  fs.writeFileSync(marker, "");
  assertRefused(await run());
  assert.equal(fs.existsSync(directory), false);
});

test(
  "unsupported platforms leave no files and warn only on stderr",
  { skip: supportsAudit },
  async (t) => {
    const { home, run } = fixture(t, "1");
    const check = diagnostics(t);
    assert.ok(!(await run()).isError);
    assert.deepEqual(fs.readdirSync(home), []);
    check(1);
  },
);

function auditTest(name, body) {
  test(name, { skip: !supportsAudit }, async (t) => {
    const context = fixture(t, "1");
    await body({ ...context, t, check: diagnostics(t) });
  });
}

auditTest(
  "opt-in records only completion metadata, once per attempt",
  async ({ directory, run, check }) => {
    const ids = new Set();
    for (const [outcome, exitCode, error] of [
      ["success", 0],
      ["failure", 9],
      ["failure", null, new Error("SYNTHETIC_spawn")],
      ["timeout", null, Object.assign(new Error("SYNTHETIC_abort"), { name: "AbortError" })],
    ]) {
      const output = { stdout: "SYNTHETIC_stdout", stderr: "SYNTHETIC_stderr" };
      spawn.mock.mockImplementationOnce(() => fakeChild({ ...output, code: exitCode, error }));
      const result = await run({
        command: "SYNTHETIC_command",
        cwd: "SYNTHETIC_path",
        timeout: 123456789,
        env: {
          SYNTHETIC_name: "SYNTHETIC_value",
          HOME: "SYNTHETIC_home",
          COWORK_TERMINAL_MCP_AUDIT: "0",
        },
      });
      const timedOut = outcome === "timeout";
      if (error && !timedOut) assert.equal(result.isError, true);
      else assert.deepEqual(JSON.parse(result.content[0].text), { ...output, exitCode, timedOut });
      const files = fs.readdirSync(directory);
      assert.equal(files.length, 1);
      const file = path.join(directory, files[0]);
      assert.equal(fs.statSync(directory).mode & 0o777, 0o700);
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
      assert.equal(fs.statSync(file).uid, process.geteuid());
      const log = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(log, /SYNTHETIC/);
      assert.ok(log.endsWith("\n"));
      const lines = log.trimEnd().split("\n");
      assert.equal(lines.length, ids.size + 1);
      const record = JSON.parse(lines.at(-1));
      assert.match(
        record.requestId,
        /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
      );
      assert.ok(!ids.has(record.requestId));
      ids.add(record.requestId);
      assert.deepEqual(record, {
        timestamp: "2026-01-02T00:00:00.000Z",
        requestId: record.requestId,
        outcome,
        exitCode,
        durationMs: 12,
        timedOut,
      });
    }
    check();
  },
);

const maxBytes = 16 * 1024;
const logFiles = (directory) =>
  fs
    .readdirSync(directory)
    .sort()
    .map((name) => path.join(directory, name));

auditTest(
  "overlapping calls rotate before the byte cap and retain two generations",
  async ({ directory, run, check }) => {
    const count = 220;
    const results = await Promise.all(Array.from({ length: count }, () => run()));
    assert.ok(results.every((result) => !result.isError));
    const files = logFiles(directory);
    assert.equal(files.length, 2);
    const ids = new Set();
    for (const [index, file] of files.entries()) {
      assert.ok(path.basename(file).startsWith(`${index + 2}-`));
      const stat = fs.statSync(file);
      assert.equal(stat.mode & 0o777, 0o600);
      assert.ok(stat.size <= maxBytes);
      const log = fs.readFileSync(file, "utf8");
      const lines = log.trimEnd().split("\n");
      const capacity = Math.floor(maxBytes / Buffer.byteLength(lines[0] + "\n"));
      assert.equal(lines.length, index === 0 ? capacity : count - 2 * capacity);
      for (const line of lines) {
        const { requestId } = JSON.parse(line);
        assert.ok(!ids.has(requestId));
        ids.add(requestId);
      }
    }
    check();
  },
);

auditTest(
  "a competing writer holds rotation until it releases the lock",
  async ({ t, directory, run, check }) => {
    await run();
    const [file] = logFiles(directory);
    const line = fs.readFileSync(file, "utf8");
    const lock = path.join(directory, ".lock");
    fs.mkdirSync(lock);
    const wait = t.mock.method(timers, "setTimeout", async () => {});
    await run();
    assert.ok(fs.existsSync(lock));
    assert.equal(fs.readFileSync(file, "utf8"), line);
    check(1);

    const full = line.repeat(Math.floor(maxBytes / Buffer.byteLength(line)));
    wait.mock.mockImplementationOnce(async () => {
      fs.writeFileSync(file, full);
      fs.rmdirSync(lock);
    });
    await run();
    assert.equal(logFiles(directory).length, 2);
    assert.equal(fs.readFileSync(file, "utf8"), full);
    check(1);
  },
);

auditTest(
  "rotation preserves existing files on a failed write or unrelated contents",
  async ({ t, directory, run, check }) => {
    await run();
    const [previous] = logFiles(directory);
    const line = fs.readFileSync(previous, "utf8");
    const active = path.join(directory, path.basename(previous).replace(/^1-/, "2-"));
    const full = line.repeat(Math.floor(maxBytes / Buffer.byteLength(line)));
    fs.writeFileSync(active, full, { flag: "wx", mode: 0o600 });
    const write = fs.writeFileSync;
    const failure = t.mock.method(fs, "writeFileSync", (fd, data) => {
      write(fd, data.subarray(0, 5));
      throw new Error("SYNTHETIC_disk_full");
    });
    await run();
    failure.mock.restore();
    assert.deepEqual(logFiles(directory), [previous, active]);
    assert.equal(fs.readFileSync(previous, "utf8"), line);
    assert.equal(fs.readFileSync(active, "utf8"), full);
    check(1);

    const unrelated = line + "SYNTHETIC_user_data\n";
    fs.writeFileSync(previous, unrelated);
    await run();
    assert.deepEqual(logFiles(directory), [previous, active]);
    assert.equal(fs.readFileSync(previous, "utf8"), unrelated);
    assert.equal(fs.readFileSync(active, "utf8"), full);
    check(2);
  },
);

auditTest(
  "unsafe paths, permissions, links and ownership are left alone",
  async ({ t, home, directory, run, check }) => {
    const other = path.join(home, "SYNTHETIC_other");
    fs.mkdirSync(other, { mode: 0o700 });
    fs.symlinkSync(other, directory);
    await run();
    assert.deepEqual(fs.readdirSync(other), []);
    fs.unlinkSync(directory);
    fs.chmodSync(home, 0o770);
    await run();
    assert.ok(!fs.existsSync(directory));
    fs.chmodSync(home, 0o700);
    await run();
    const [file] = logFiles(directory);
    const original = fs.readFileSync(file, "utf8");
    fs.chmodSync(directory, 0o755);
    await run();
    assert.equal(fs.statSync(directory).mode & 0o777, 0o755);
    fs.chmodSync(directory, 0o700);
    fs.chmodSync(file, 0o644);
    await run();
    assert.equal(fs.statSync(file).mode & 0o777, 0o644);
    fs.chmodSync(file, 0o600);
    const alias = path.join(other, "SYNTHETIC_alias");
    fs.linkSync(file, alias);
    await run();
    fs.unlinkSync(file);
    fs.symlinkSync(alias, file);
    await run();
    assert.ok(fs.lstatSync(file).isSymbolicLink());
    fs.renameSync(alias, file);
    const fstat = fs.fstatSync;
    t.mock.method(fs, "fstatSync", (fd) => {
      const stat = fstat(fd);
      stat.uid++;
      return stat;
    });
    await run();
    assert.equal(fs.readFileSync(file, "utf8"), original);
    check(7);
  },
);

auditTest(
  "write errors give a fixed warning and preserve the tool response",
  async ({ t, directory, run, check }) => {
    t.mock.method(fs, "writeFileSync", () => {
      throw new Error("SYNTHETIC_io_details");
    });
    const result = await run();
    assert.deepEqual(JSON.parse(result.content[0].text), {
      stdout: demoMessage,
      stderr: "",
      exitCode: 0,
      timedOut: false,
    });
    assert.deepEqual(fs.readdirSync(directory), []);
    check(1);
  },
);
