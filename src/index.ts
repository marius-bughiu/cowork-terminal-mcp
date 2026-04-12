#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerExecuteCommand } from "./tools/execute-command.js";

const server = new McpServer({
  name: "cowork-terminal-mcp",
  version: "0.1.0",
});

registerExecuteCommand(server);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("cowork-terminal-mcp server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});

process.on("SIGINT", async () => {
  await server.close();
  process.exit(0);
});
