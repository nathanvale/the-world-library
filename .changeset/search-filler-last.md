---
"the-world-library": minor
---

Catalog Search takes an optional Search Ranking. `plain`, the default, keeps the catalog index's own relevance, so existing callers see no change. `filler-last` moves Filler (a Work with no Goodreads id, no library holdings and at least two filler signs in every Edition) below every other result within the first 100 results. The CLI takes it as `search --ranking`, and the MCP `search_catalog` tool as `ranking`.
