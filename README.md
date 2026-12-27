# cowork-terminal-mcp

[![npm version](https://img.shields.io/npm/v/cowork-terminal-mcp)](https://www.npmjs.com/package/cowork-terminal-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)

MCP server that gives Claude Cowork access to the host terminal.

## What is this?

[Claude Cowork](https://www.anthropic.com/claude-cowork) runs inside a sandboxed Linux VM on your machine, so it cannot directly execute commands on the host. This MCP server runs on the **host** and exposes a single `execute_command` tool over stdio, bridging that gap.

(It also works with Claude Code CLI if you want the same host-terminal escape hatch there.)

To block new commands, use the [local off switch](#local-off-switch).

## Installation

This server runs on the **host machine**. Pick the instructions that match how you use Claude.

### For Claude Cowork

Claude Cowork reads MCP servers from the **Claude Desktop** config and passes them through into its sandboxed VM. Edit (or create) Claude Desktop's config file:

- **Windows (Microsoft Store install):** `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\claude_desktop_config.json`
- **Windows (standard install):** `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`

Add the server:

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

Use a terminal on the **host**, as the account running this server. Create an empty file named `.cowork-terminal-mcp.disabled` in that account's home directory. The switch applies to both Claude Desktop (Cowork) and Claude Code.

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

Leave the marker in place while removing all registrations. Use the name you registered if it differs from `cowork-terminal`.

- **[Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers)** — Open Settings → Developer → Edit Config. Remove only the `cowork-terminal` entry under `mcpServers` in `claude_desktop_config.json`. Save valid JSON, fully quit and restart Desktop, then confirm the server is absent from the Developer list.
- **[Claude Code](https://code.claude.com/docs/en/mcp)** — In the project where you added it, run `claude mcp remove cowork-terminal --scope local`. For other registrations, use the matching `--scope user` or `--scope project`. Start a fresh session in each affected project and check that `/mcp` no longer lists the server.

Stop any copies you started manually. If you installed globally, run `npm uninstall -g cowork-terminal-mcp`. The `npx` setup needs no global uninstall. You can leave the marker in place to keep future installs disabled.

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

To verify the switch in isolation, run `npm test` after installing dependencies. It builds the project and checks the handler with temporary home directories and a mocked `spawn`, without starting the server or running commands through it.

Use watch mode during development:

```bash
npm run dev
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

[MIT](LICENSE)
