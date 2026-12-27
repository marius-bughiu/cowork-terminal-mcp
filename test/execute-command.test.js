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
import { URL } from "node:url";
import { registerExecuteCommand } from "../dist/tools/execute-command.js";

const demoMessage = "MCP-OK";
const spawn = mock.method(childProcess, "spawn", () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  setImmediate(() => {
    child.stdout.emit("data", Buffer.from(demoMessage));
    child.emit("close", 0);
  });
  return child;
});
// Keep the tool's named import of spawn bound to the mock for the entire suite.
syncBuiltinESMExports();
after(() => {
  mock.restoreAll();
  syncBuiltinESMExports();
});

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cowork-terminal-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, "homedir", () => home);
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
