# Contributing

Contributions are welcome! Here's how to get started.

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold it.

## Development setup

```bash
git clone https://github.com/marius-bughiu/cowork-terminal-mcp.git
cd cowork-terminal-mcp
npm install
npm run build
```

## Making changes

1. Fork the repository
2. Create a feature branch: `git checkout -b my-feature`
3. Make your changes
4. Run the linter: `npm run lint`
5. Check formatting: `npm run format:check`
6. Build: `npm run build`
7. Commit your changes
8. Push to your fork and open a pull request

## Code style

- TypeScript strict mode
- All logging must use `console.error` (never `console.log` — stdout is reserved for MCP protocol)
- Use ESLint and Prettier (configs are in the repo)

## Reporting bugs

Open an issue at https://github.com/marius-bughiu/cowork-terminal-mcp/issues with:

- Steps to reproduce
- Expected vs actual behavior
- Your OS, Node.js version, and Claude Cowork / Claude Code version
