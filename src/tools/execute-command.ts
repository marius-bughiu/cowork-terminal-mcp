import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spawn } from "node:child_process";
import os from "node:os";

const MAX_OUTPUT_SIZE = 1024 * 1024; // 1MB per stream

const TOOL_DESCRIPTION = `Execute a bash command on the host terminal. Returns stdout, stderr, and exit code.

The command runs in bash on all platforms (bash must be available — on Windows, Git Bash is typically present). Use standard bash idioms:

- Prefer the \`cwd\` parameter over \`cd <path> &&\` — pass the working directory explicitly.
- For multi-line arguments (PR bodies, commit messages, file contents), use a heredoc:

    gh pr create --title "My PR" --body "$(cat <<'EOF'
    ## Summary

    - First item
    - Second item
    EOF
    )"

  Pass real newlines in the JSON \`command\` string (i.e. the \`\\n\` escape, which JSON decodes to a real newline). Do NOT rely on the shell to interpret \`\\n\` inside double-quoted strings — it won't.`;

export function registerExecuteCommand(server: McpServer): void {
  server.tool(
    "execute_command",
    TOOL_DESCRIPTION,
    {
      command: z
        .string()
        .describe("The bash command to execute. Use heredocs for multi-line content."),
      cwd: z
        .string()
        .optional()
        .describe(
          "Working directory (defaults to user home directory). Prefer this over `cd <path> &&` in the command.",
        ),
      timeout: z
        .number()
        .positive()
        .optional()
        .default(30000)
        .describe("Timeout in milliseconds (default: 30000)"),
      env: z.record(z.string()).optional().describe("Additional environment variables to set"),
      shell: z
        .string()
        .optional()
        .default("bash")
        .describe(
          "Shell to run the command in (default: bash). Change only if bash is unavailable.",
        ),
    },
    async ({ command, cwd, timeout, env, shell }) => {
      const workingDir = cwd || os.homedir();

      try {
        const result = await executeCommand(command, {
          cwd: workingDir,
          timeout,
          env: env ? { ...process.env, ...env } : process.env,
          shell,
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Error: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

interface ExecOptions {
  cwd: string;
  timeout: number;
  env: NodeJS.ProcessEnv;
  shell: string;
}

interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
}

function executeCommand(command: string, options: ExecOptions): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const abortController = new AbortController();

    const child = spawn(command, {
      cwd: options.cwd,
      env: options.env as Record<string, string>,
      shell: options.shell,
      signal: abortController.signal,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let stdoutTruncated = false;
    let stderrTruncated = false;

    child.stdout!.on("data", (data: Buffer) => {
      if (stdout.length < MAX_OUTPUT_SIZE) {
        stdout += data.toString();
        if (stdout.length > MAX_OUTPUT_SIZE) {
          stdout = stdout.slice(0, MAX_OUTPUT_SIZE);
          stdoutTruncated = true;
        }
      }
    });

    child.stderr!.on("data", (data: Buffer) => {
      if (stderr.length < MAX_OUTPUT_SIZE) {
        stderr += data.toString();
        if (stderr.length > MAX_OUTPUT_SIZE) {
          stderr = stderr.slice(0, MAX_OUTPUT_SIZE);
          stderrTruncated = true;
        }
      }
    });

    const timer = setTimeout(() => {
      abortController.abort();
    }, options.timeout);

    child.on("error", (error) => {
      clearTimeout(timer);
      if (error.name === "AbortError") {
        resolve({
          stdout: stdout + (stdoutTruncated ? "\n[stdout truncated at 1MB]" : ""),
          stderr: stderr + (stderrTruncated ? "\n[stderr truncated at 1MB]" : ""),
          exitCode: null,
          timedOut: true,
        });
      } else {
        reject(error);
      }
    });

    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({
        stdout: stdout + (stdoutTruncated ? "\n[stdout truncated at 1MB]" : ""),
        stderr: stderr + (stderrTruncated ? "\n[stderr truncated at 1MB]" : ""),
        exitCode,
        timedOut: false,
      });
    });
  });
}
