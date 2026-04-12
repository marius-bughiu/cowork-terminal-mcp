# cowork-terminal-mcp

[![npm version](https://img.shields.io/npm/v/cowork-terminal-mcp)](https://www.npmjs.com/package/cowork-terminal-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)

MCP server that gives sandboxed Claude Code access to the host terminal.

## What is this?

When Claude Code runs in a sandboxed environment (e.g. Claude Cowork), it cannot directly execute commands on the host machine. This MCP server runs on the **host** and exposes a single `execute_command` tool over stdio, bridging that gap.

## Installation

### Quick start with Claude Code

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

### Manual configuration

Add to your Claude Code MCP settings (`~/.claude.json`):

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

## Available tools

| Tool | Description |
|------|-------------|
| `execute_command` | Run a shell command on the host terminal |

### `execute_command`

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `command` | `string` | *(required)* | The command to execute |
| `cwd` | `string` | Home directory | Working directory |
| `timeout` | `number` | `30000` | Timeout in milliseconds |
| `env` | `Record<string, string>` | — | Additional environment variables |
| `shell` | `boolean` | `true` | Run command in a shell |

Returns JSON with `stdout`, `stderr`, `exitCode`, and `timedOut` fields. Output is capped at 1MB per stream.

## Security

This server **intentionally provides unrestricted shell access** to the host machine. It is designed for local use only, where you trust the client connecting to it.

- Run only on machines you trust
- Do not expose over a network
- The stdio transport ensures only a local process can connect
- Review commands before approving execution in Claude Code

## Development

```bash
git clone https://github.com/marius-bughiu/cowork-terminal-mcp.git
cd cowork-terminal-mcp
npm install
npm run build
npm start
```

Use watch mode during development:

```bash
npm run dev
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

[MIT](LICENSE)
