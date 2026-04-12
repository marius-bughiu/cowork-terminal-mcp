import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spawn } from "node:child_process";
import os from "node:os";

const MAX_OUTPUT_SIZE = 1024 * 1024; // 1MB per stream

const TOOL_DESCRIPTION = `Execute a shell command on the host terminal. Returns stdout, stderr, and exit code.

IMPORTANT:
- Prefer the \`cwd\` parameter over \`cd <path> &&\` — pass the working directory explicitly.
- For multi-line arguments (PR bodies, commit messages, file contents), pipe content via \`stdin\` and use the target tool's stdin mode (\`gh pr create --body-file -\`, \`git commit -F -\`, \`cat > file.txt\`). Shells do NOT interpret \`\\n\` inside double-quoted strings, so embedding escape sequences in the command will result in literal \`\\n\` text reaching the tool.`;

export function registerExecuteCommand(server: McpServer): void {
  server.tool(
    "execute_command",
    TOOL_DESCRIPTION,
    {
      command: z
        .string()
        .describe(
          "The command to execute. Keep it to a single command; use `cwd` for directory and `stdin` for multi-line input.",
        ),
      cwd: z
        .string()
        .optional()
        .describe(
          "Working directory (defaults to user home directory). Prefer this over `cd <path> &&` in the command.",
        ),
      stdin: z
        .string()
        .optional()
        .describe(
          "Content to pipe to the command's stdin. Use for multi-line content like PR bodies or commit messages (pair with `--body-file -`, `-F -`, etc.).",
        ),
      timeout: z
        .number()
        .positive()
        .optional()
        .default(30000)
        .describe("Timeout in milliseconds (default: 30000)"),
      env: z.record(z.string()).optional().describe("Additional environment variables to set"),
      shell: z
        .boolean()
        .optional()
        .default(true)
        .describe("Run command in a shell (default: true)"),
    },
    async ({ command, cwd, stdin, timeout, env, shell }) => {
      const workingDir = cwd || os.homedir();

      try {
        const result = await executeCommand(command, {
          cwd: workingDir,
          stdin,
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
  stdin: string | undefined;
  timeout: number;
  env: NodeJS.ProcessEnv;
  shell: boolean;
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
    const hasStdin = options.stdin !== undefined;

    const stdinMode: "pipe" | "ignore" = hasStdin ? "pipe" : "ignore";
    const child = spawn(command, {
      cwd: options.cwd,
      env: options.env as Record<string, string>,
      shell: options.shell,
      signal: abortController.signal,
      stdio: [stdinMode, "pipe", "pipe"] as const,
    });

    if (hasStdin && child.stdin) {
      child.stdin.on("error", () => {
        // Child may close stdin before we finish writing; swallow EPIPE
      });
      child.stdin.write(options.stdin!);
      child.stdin.end();
    }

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
