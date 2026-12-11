# 0002. Library Archive on the internal disk

Date: 2026-12-11
Status: Accepted (Nathan, 11 December 2026, on issue #5)

Replaces the "permanent downloads" half of decision 2 in [0001](catalog-index-mcp-server.md). The catalog data stays on the external drive.

## Context and Problem

On 11 December 2026 every MCP `download_library_file` call hung with no error. The `launchd`-run `bun` was waiting on a macOS privacy prompt to open files on the removable volume `/Volumes/LibraryData`, and nobody sees prompts on the headless `mac-mini`. A `sample` showed 4 threads blocked in `openat`. The CLI over SSH was never affected.

`mise run mcp:install` writes the `bun` path from `mise which bun`, which holds the version number. macOS ties the removable-volume grant to that executable, so a Bun upgrade is likely to bring the prompt back. Question: where should the Library Archive (`WORLD_LIBRARY_DOWNLOAD_DIR`) live so a Bun upgrade cannot silently stop downloads?

## Decision Drivers

- A Bun upgrade must not stop downloads.
- No step a person must remember after each upgrade.
- Grant the service no more access than downloads need.
- Enough space for the Library Files the household keeps.

## Considered Options

- A. Library Archive on the internal disk.
- B. A copy of Bun at a fixed path, re-copied on each upgrade, keeping the removable-volume grant.
- C. Full Disk Access for the `bun` binary.

## Decision

We will choose A: `WORLD_LIBRARY_DOWNLOAD_DIR=$HOME/.local/share/nathanvale.com/the-world-library/books` on `mac-mini`. It removes the removable-volume access instead of managing a permission, so it meets the first three drivers with no upgrade step. The folder sits in the `nathanvale.com` suite folder that agent-engineering ADR 0005 reserves in each XDG base directory, named after the `the-world-library` command.

## Consequences

- Positive: no macOS privacy prompt on the download path, whatever Bun version runs.
- Positive: downloads no longer depend on the external drive being mounted.
- Negative: the Library Archive uses internal disk space and needs watching as it grows.
- Neutral: existing Library Files in `/Volumes/LibraryData/books` are copied once. Copy them with the same folder layout: a Signed Download Link signs the relative path and its expiry, and the server resolves that path against the current `WORLD_LIBRARY_DOWNLOAD_DIR`, so an unexpired link (at most 900 seconds old) still works after the move.

## Options and Tradeoffs

### A. Internal disk

- Good: removes the cause; nothing to redo on upgrade.
- Bad: smaller disk than the 4 TB drive.

### B. Fixed-path Bun copy

- Good: keeps downloads on the large drive.
- Bad: forgetting the re-copy after an upgrade is the same silent hang.

### C. Full Disk Access

- Good: one grant.
- Bad: much broader access than downloads need, and tied to the binary the same way, so it needs B as well.

## Confirmation

- On `mac-mini`, after the env change and `mise run mcp:restart`, the MCP journey downloads a file and the Tool Call Log (#6, merged in #19) shows a `tool_call_finished` line for it.
- After the next Bun upgrade and `mise run mcp:install`, the same journey passes with no prompt.
- Revisit if the Library Archive outgrows the internal disk; then take B.

## References

- Issue #5, roadmap #3, Tool Call Log (#6, merged in #19).
- agent-engineering ADR 0005 (suite folder named `nathanvale.com`), nathanvale/agent-engineering#29.
