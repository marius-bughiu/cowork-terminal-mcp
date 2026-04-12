# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - Unreleased

### Added

- `execute_command` tool — run shell commands on the host terminal
- Configurable working directory, timeout, environment variables, and shell mode
- Output capping at 1MB per stream to prevent memory issues
- Stdio transport for local-only connections
