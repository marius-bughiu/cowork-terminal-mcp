# cowork-terminal-mcp

[![npm version](https://img.shields.io/npm/v/cowork-terminal-mcp)](https://www.npmjs.com/package/cowork-terminal-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)

This local MCP server gives [Claude Cowork](https://www.anthropic.com/claude-cowork) and Claude Code one tool, `execute_command`.

## Safe first run

**This grants unrestricted host shell access.** Bash runs outside Cowork's sandbox. Commands inherit the server account's file, environment and network access. They can read secrets or delete files outside the project.

- The **client** controls prompts and saved approvals. Use a trusted client that asks every time. Never grant blanket approval.
- The **server** has no approval prompt. Its [local off switch](#local-off-switch) blocks new commands when a marker exists or cannot be checked. Running commands continue.

Neither project scope nor `cwd` limits host access. Use a disposable, non-admin account with no secrets or sensitive files, an empty project and one session. Skip setup if a narrower tool suffices.

### Start with execution disabled

The switch is [unreleased](CHANGELOG.md). Older packages ignore it. Use a reviewed [source checkout](https://github.com/marius-bughiu/cowork-terminal-mcp) containing the switch. With Node.js, npm and [Bash](#requirements) installed, build from the repository root.

```bash
npm ci --ignore-scripts
npm run build
```

**Before connecting**, check the server account's home for `.cowork-terminal-mcp.disabled`. Stop if it already exists or you cannot verify the build or home. [Create and verify the marker](#local-off-switch) locally. Leave it in place.

### Connect one client

Substitute the absolute path to your built `dist/index.js`. On Windows use forward slashes as in `C:/path/to/dist/index.js`.

**Cowork on macOS or Windows** — Merge only `cowork-terminal` into the [Desktop config](#for-claude-cowork). Preserve existing entries. Fully quit and restart Desktop, then open a fresh Cowork session.

```json
{
  "mcpServers": {
    "cowork-terminal": {
      "command": "node",
      "args": [
        "/path/to/dist/index.js"
      ]
    }
  }
}
```

**Claude Code** — Register only for yourself in the empty project. Start a fresh session there and check `/mcp`.

```bash
claude mcp add --scope local cowork-terminal -- node "/path/to/dist/index.js"
```

### Verify the demo

**If no prompt appears, arguments are hidden or a check fails**, stop the session immediately, set or keep the marker and [remove access](#remove-the-server-completely). A call may already have run. Check saved approvals, the build and home before reconnecting.

Find `cowork-terminal` in the client's tool list. Request one call to its `execute_command` with exactly these arguments. This Bash builtin prints a fixed message without file changes, network use or personal data.

```json
{
  "command": "printf 'MCP-OK'"
}
```

1. **Decline first.** Check the server, tool and full arguments at every prompt. Reject this call. Expect no server result. Always reject automatic retries, changes, extra arguments or substitutes like built-in Bash.
2. **Check the switch.** Request the identical call again and approve once. Expect **Execution disabled** with the tool still listed. Stop on **Execution blocked** (marker check failed) or any other result.
3. **Run once.** Only after both checks pass, [remove your marker locally](#local-off-switch). Request the same call and approve it once. Compare the actual tool result, including exit code `0`, with this JSON.

```json
{
  "stdout": "MCP-OK",
  "stderr": "",
  "exitCode": 0,
  "timedOut": false
}
```

**Finish** by restoring the marker and [removing access](#remove-the-server-completely). Confirm `execute_command` is unavailable without trying another call.

## Installation

The package examples below are alternatives to the [first-run build](#start-with-execution-disabled). Do not register both. `npx -y` can download and run the package without an install prompt. Verify the package includes the switch before relying on it.

### For Claude Cowork

Open Claude Desktop's `claude_desktop_config.json` for your installation. Use Settings → Developer → Edit Config where available.

- **Windows (Microsoft Store install):** `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\claude_desktop_config.json`
- **Windows (standard install):** `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`

For the npm package, add the server under `mcpServers`, preserving other entries.

```json
{
  "mcpServers": {
    "cowork-terminal": {
      "command": "npx",
      "args": ["-y", "cowork-terminal-mcp"]
    }
  }
}
```

On Windows, wrap the command in `cmd /c` so `npx` resolves correctly:

```json
{
  "mcpServers": {
    "cowork-terminal": {
      "command": "cmd",
      "args": ["/c", "npx", "-y", "cowork-terminal-mcp"]
    }
  }
}
```

Restart Claude Desktop, then open a Cowork session — the `execute_command` tool will be available.

### For Claude Code (CLI)

```bash
claude mcp add cowork-terminal -- npx -y cowork-terminal-mcp
```

On Windows (outside WSL):

```bash
claude mcp add cowork-terminal -- cmd /c npx -y cowork-terminal-mcp
```

### Run directly

```bash
npx cowork-terminal-mcp
```

### Install globally

```bash
npm install -g cowork-terminal-mcp
cowork-terminal-mcp
```

## Requirements

- **bash** — commands always run in bash.
  - On **Windows**: [Git for Windows](https://git-scm.com/download/win) must be installed. The server resolves the Git Bash binary by absolute path (searching `Program Files\Git\bin`, `Program Files\Git\usr\bin`, and the `%LOCALAPPDATA%\Programs\Git` variants) and **never** falls back to `System32\bash.exe` (which is the WSL launcher — WSL can't see Windows PATH or run `.exe` files). If Git Bash is not found, the server fails to start with a clear error.
  - On **macOS/Linux**: uses whatever `bash` is on `PATH`.

## Available tools

| Tool | Description |
|------|-------------|
| `execute_command` | Run a bash command on the host terminal |

### `execute_command`

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `command` | `string` | *(required)* | The bash command to execute |
| `cwd` | `string` | Home directory | Working directory (prefer this over `cd <path> &&`) |
| `timeout` | `number` | `30000` | Timeout in milliseconds |
| `env` | `Record<string, string>` | — | Additional environment variables |

Returns JSON with `stdout`, `stderr`, `exitCode`, and `timedOut` fields. Output is capped at 1MB per stream.

#### Multi-line content

Use a bash heredoc. The `\n` characters in the JSON `command` string are decoded to real newlines by the JSON parser before bash sees them — so heredocs work as expected:

```json
{
  "command": "gh pr create --title \"My PR\" --body \"$(cat <<'EOF'\n## Summary\n\n- First item\n- Second item\nEOF\n)\"",
  "cwd": "/path/to/repo"
}
```

Do NOT embed `\n` inside double-quoted bash strings hoping the shell will interpret them — it won't. Use heredocs for any multi-line argument.

## Local off switch

Use a terminal on the **host**, as the account running this server. Create an empty file named `.cowork-terminal-mcp.disabled` in that account's home directory. The switch affects all compatible servers sharing this home, including Claude Desktop (Cowork) and Claude Code.

**Disable and verify on macOS or Linux**

```bash
touch "$HOME/.cowork-terminal-mcp.disabled"
ls -ld "$HOME/.cowork-terminal-mcp.disabled"
```

**Disable and verify on Windows (PowerShell)**

```powershell
New-Item -ItemType File -Path "$env:USERPROFILE\.cowork-terminal-mcp.disabled"
Get-Item -Force -LiteralPath "$env:USERPROFILE\.cowork-terminal-mcp.disabled"
```

**What you can verify**

- The listing confirms the marker exists at the expected path. Verify that the running server uses this home directory and a build that includes the switch. Older builds ignore the file.
- The tool stays listed. On the next call, **Execution disabled** means the server found the marker. **Execution blocked** means it could not check the marker. Both errors occur before Bash starts. No restart or test command is needed.
- The server checks its own home on every call, regardless of the requested `cwd` or `env`. Any entry at that path counts, including a directory or broken link. The server never reads the contents.

**Re-enable locally** by removing the file you created. If the check failed, restore the server's access to its home directory first.

- macOS or Linux — `rm "$HOME/.cowork-terminal-mcp.disabled"`
- Windows (PowerShell) — `Remove-Item -LiteralPath "$env:USERPROFILE\.cowork-terminal-mcp.disabled"`

The next call can run once the server confirms the marker is absent. **Running commands continue.** An approved command could still change the marker. The switch provides no sandbox and leaves other tools unaffected.

### Remove the server completely

Leave the marker in place while removing all registrations. End active sessions and revoke any saved approvals for this tool. Use the name you registered if it differs from `cowork-terminal`.

- **[Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers)** — Open the [Desktop config](#for-claude-cowork). Remove only the `cowork-terminal` entry under `mcpServers`. Save valid JSON, fully quit and restart Desktop, then check the [local MCP servers list](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers) and open a fresh Cowork session.
- **[Claude Code](https://code.claude.com/docs/en/mcp)** — In the project where you added it, run `claude mcp remove cowork-terminal --scope local`. For other registrations, use the matching `--scope user` or `--scope project`. Start a fresh session in each affected project and check that `/mcp` no longer lists the server.

Stop any copies you started manually. If you installed globally, run `npm uninstall -g cowork-terminal-mcp`. The `npx` setup needs no global uninstall.

**Verify removal in each fresh session.** Inspect the client's server and tool lists without issuing a command. Both `cowork-terminal` and its `execute_command` must be absent. A disabled or disconnected listing still counts as registered. If either remains, keep the marker, check for duplicate names, clients or scopes and repeat removal. Other shell tools are independent.

Once verified, discard only the disposable checkout you created for this exercise. Leave the marker to block future compatible installs or remove only the marker you created.

## Optional local audit log

**Off by default.** On macOS or Linux, use a build with this [unreleased feature](CHANGELOG.md). Set `COWORK_TERMINAL_MCP_AUDIT=1` in the **server's launch environment** and restart it. For Desktop, merge `"COWORK_TERMINAL_MCP_AUDIT": "1"` into the server entry's `env` object. A tool request's `env` and `cwd` cannot configure or redirect the log.

After each execution attempt, the server writes one local JSON line containing only the UTC completion time, random request ID, outcome (`success`, `failure` or `timeout`), exit code (`null` if unavailable), duration in milliseconds and timeout flag. Calls refused by the off switch never reach this step. The audit excludes commands, hashes, paths, environment names and values, output and error text. It sends nothing over the network.

- Use a **local, unsynced home** owned by the server account, with no group or other write access. The server creates `~/.cowork-terminal-mcp.audit/` with mode `0700` and `<generation>-<first-request-id>.jsonl` files with mode `0600`. It keeps the latest two files, rotating before a line would exceed **16 KiB per file**. The highest generation number is current.
- **Windows** leaves logging disabled because the server cannot enforce owner-only access there. An opt-in attempt on an unsupported platform, an unsafe file, a persistent lock or a write failure produces only `Warning: local audit log unavailable.` on stderr. The tool result is unchanged.
- **Best effort only.** Timings can reveal activity. The log is not tamper-proof. Commands running as the same user can change or remove it. A crash can leave an incomplete line, an extra generation or a lock that prevents further writes. Missing records do not prove inactivity.

**Disable and remove test data** by unsetting the launch variable in every registration and stopping all servers using that home. Disabling leaves existing records in place. In the verified audit directory, delete only the numbered JSONL files you recognize as your test logs. If a crash left an empty `.lock` directory, remove it only with all writers stopped. Remove the audit directory only if empty. Leave unfamiliar entries and the separate off-switch marker alone. Restart without the variable to keep logging off.

## Security

This server **intentionally provides unrestricted shell access** to the host machine. It is designed for local use only, where you trust the client connecting to it.

- Run only on machines you trust
- Do not expose over a network
- The stdio transport ensures only a local process can connect
- Review commands before approving execution

## Development

```bash
git clone https://github.com/marius-bughiu/cowork-terminal-mcp.git
cd cowork-terminal-mcp
npm install
npm run build
npm start
```

To verify the documented demo, switch and audit in isolation, run `npm test` after installing dependencies. It builds the project and checks the handler with temporary homes, synthetic data, a mocked clock and a mocked `spawn`. It removes the temporary homes after testing without starting the server or running commands through it.

Use watch mode during development:

```bash
npm run dev
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

[MIT](LICENSE)
