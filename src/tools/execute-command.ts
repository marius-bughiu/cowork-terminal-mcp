import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { spawn } from "node:child_process";
import { existsSync, lstatSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startAudit } from "../audit.js";

const MAX_OUTPUT_SIZE = 1024 * 1024; // 1MB per stream
const DISABLE_MARKER = ".cowork-terminal-mcp.disabled";

function checkExecutionEnabled(): string {
  try {
    const home = os.homedir();
    // A missing home would also make the marker look absent.
    if (!path.isAbsolute(home) || !statSync(home).isDirectory()) {
      throw new Error("Invalid server home directory");
    }
    // Count any entry, including a dangling symlink. Only absence permits execution.
    if (!lstatSync(path.join(home, DISABLE_MARKER), { throwIfNoEntry: false })) {
      return home;
    }
  } catch {
    throw new Error(
      `Execution blocked: cannot check ${DISABLE_MARKER} in the server user's home directory. To re-enable, restore access locally and remove the marker if present.`,
    );
  }
  throw new Error(
    `Execution disabled. To re-enable, remove ${DISABLE_MARKER} locally from the server user's home directory.`,
  );
}

function resolveBashPath(): string {
  if (process.platform !== "win32") {
    return "bash";
  }

  // On Windows, spawn("bash") resolves via PATH lookup and System32 usually
  // wins — that's the WSL launcher, not Git Bash. WSL bash can't run Windows
  // .exe files or see Windows PATH, so we pin to Git Bash explicitly.
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localAppData = process.env.LOCALAPPDATA || "";

  const candidates = [
    path.join(programFiles, "Git", "bin", "bash.exe"),
    path.join(programFiles, "Git", "usr", "bin", "bash.exe"),
    path.join(programFilesX86, "Git", "bin", "bash.exe"),
    path.join(programFilesX86, "Git", "usr", "bin", "bash.exe"),
    localAppData && path.join(localAppData, "Programs", "Git", "bin", "bash.exe"),
    localAppData && path.join(localAppData, "Programs", "Git", "usr", "bin", "bash.exe"),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Git Bash not found. cowork-terminal-mcp requires Git for Windows (https://git-scm.com/download/win). Searched:\n  ${candidates.join("\n  ")}`,
  );
}

const BASH_PATH = resolveBashPath();

const TOOL_DESCRIPTION = `Execute a bash command on the host terminal. Returns stdout, stderr, and exit code.

Commands always run in bash — on Windows this is Git Bash. Use standard bash idioms:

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
    },
    async ({ command, cwd, timeout, env }) => {
      try {
        const home = checkExecutionEnabled();
        const finishAudit = startAudit(home);
        let result: ExecResult | undefined;
        try {
          result = await executeCommand(command, {
            cwd: cwd || home,
            timeout,
            env: env ? { ...process.env, ...env } : process.env,
          });
        } finally {
          if (finishAudit) await finishAudit(result?.exitCode ?? null, result?.timedOut ?? false);
        }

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

    const child = spawn(BASH_PATH, ["-c", command], {
      cwd: options.cwd,
      env: options.env as Record<string, string>,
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
