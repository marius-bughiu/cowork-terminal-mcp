# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Create `.cowork-terminal-mcp.disabled` in the server user's home directory to block new `execute_command` calls without restarting. Calls also fail if the marker cannot be checked.
- Added a [safe first run](README.md#safe-first-run) covering client prompts, a fixed demo, the local off switch and how to verify removal.
- Added an [optional local audit log](README.md#optional-local-audit-log) for execution metadata on macOS and Linux. Logging is off by default.

## [0.4.1] - 2026-04-12

### Fixed

- **Windows: use Git Bash, never WSL.** Previously `spawn("bash")` resolved via Windows PATH, which usually finds `C:\Windows\System32\bash.exe` (WSL) before Git Bash. WSL bash runs in a Linux VM and cannot see Windows PATH or execute Windows `.exe` files — so commands like `dotnet --version` failed with "not found" even though the tool was installed. The server now resolves the Git Bash binary explicitly (common install paths under `Program Files`, `Program Files (x86)`, or `%LOCALAPPDATA%\Programs\Git`) and spawns it by absolute path. If Git Bash is not installed, the server fails fast at startup with a clear error pointing to https://git-scm.com/download/win.

## [0.4.0] - 2026-04-12

### Removed

- **`shell` parameter on `execute_command`** (breaking). The tool now always runs in bash. Exposing shell let the model pick `cmd` on Windows, which silently broke multi-line arguments — cmd terminates double-quoted strings at newlines, so heredoc bodies collapsed to their first line when the agent overrode the default. Callers that passed `shell: "..."` must drop the field.

## [0.3.0] - 2026-04-12

### Changed

- **Default shell is now `bash` on all platforms** (was: platform default — `cmd.exe` on Windows, `/bin/sh` on Unix). Claude is specifically trained for bash, and bash is available on modern Windows machines via Git Bash. Change with the `shell` parameter if bash is unavailable.
- Tool description rewritten to guide the model toward heredocs for multi-line content (the pattern Claude Code's Bash tool uses).
- `shell` parameter type changed from `boolean` to `string` (shell name or path).

### Removed

- `stdin` parameter on `execute_command`. With bash available everywhere, heredocs cover the multi-line case more naturally and match how Claude is trained.

## [0.2.0] - 2026-04-12

### Added

- `stdin` parameter on `execute_command` — pipe multi-line content (PR bodies, commit messages, file contents) to commands that read stdin (e.g. `gh pr create --body-file -`).

### Changed

- Tool description directs the model to use `cwd` instead of `cd <path> &&`.

## [0.1.0] - 2026-04-12

### Added

- `execute_command` tool — run shell commands on the host terminal
- Configurable working directory, timeout, environment variables, and shell mode
- Output capping at 1MB per stream to prevent memory issues
- Stdio transport for local-only connections
