---
"the-world-library": minor
---

The MCP server now writes a Tool Call Log: a start line and a finish line on standard error for every tool call, with the tool name, duration, outcome and cause code, and no arguments, keys or signed links. `download_library_file` now creates missing subfolders inside `WORLD_LIBRARY_DOWNLOAD_DIR`, as its description promised, and still refuses symlink escapes.
