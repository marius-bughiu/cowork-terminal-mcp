# cowork-terminal-mcp

MCP server that gives Claude Cowork (and Claude Code CLI) access to the host terminal.

## Architecture

- Single tool: `execute_command` — runs shell commands via `child_process.spawn`
- Uses `@modelcontextprotocol/sdk` v1.x with `McpServer` and `StdioServerTransport`
- ES modules throughout (`"type": "module"` in package.json)
- TypeScript strict mode, target ES2022, Node16 module resolution

## Key files

- `src/index.ts` — entry point, server setup, transport connection
- `src/tools/execute-command.ts` — the execute_command tool implementation

## Commands

- `npm run build` — compile TypeScript to dist/
- `npm run dev` — watch mode
- `npm start` — run the compiled server
- `npm run lint` — ESLint
- `npm run format:check` — Prettier check

## Important rules

- **Never use `console.log`** — stdout is reserved for MCP JSON-RPC protocol. Use `console.error` for all diagnostic output.
- Output is capped at 1MB per stream in execute_command.
- The server uses stdio transport only (local connections).
