# Security Policy

## Security model

This MCP server **intentionally provides unrestricted shell access** to the host machine. That is its entire purpose — bridging Claude Cowork's sandboxed VM (or a Claude Code CLI session) to the host terminal.

This means:

- The [local off switch](README.md#local-off-switch) blocks new calls on builds that support it. Running commands continue.
- When enabled, the server runs commands with the host account's permissions. The client controls approval prompts.
- The server should only be run locally, never exposed over a network

## Reporting vulnerabilities

If you find a security issue **in the MCP server itself** (e.g. input validation bypass, protocol-level vulnerability, or unexpected behavior), please report it via [GitHub Security Advisories](https://github.com/marius-bughiu/cowork-terminal-mcp/security/advisories/new).

Do not open a public issue for security vulnerabilities.

## Scope

In scope:

- Bugs in the MCP server code
- Protocol-level vulnerabilities
- Unexpected command execution behavior

Out of scope:

- The inherent risk of terminal access (that's the feature)
- Vulnerabilities in upstream dependencies (report those upstream)

## Recommendations

- Run this server only on trusted machines
- Do not expose it over a network — use stdio transport only
- Review commands before approving execution
