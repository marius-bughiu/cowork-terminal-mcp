# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
