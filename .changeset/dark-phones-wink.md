---
"the-world-library": patch
---

Moved the library from the repository root into the Workspace package packages/the-world-library, with its source, tests, test support and runnable scripts (MCP server, MCP journey, test runner). No behaviour changed: bun run start, bun run mcp and every mise task run the same code from its new path.
