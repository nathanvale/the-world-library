---
"the-world-library": minor
---

Catalog search counts matches only up to 1000 and fetches only the fields of the compact summary. `search` now returns compact summaries (use `record` for publisher, description and identifiers) and adds `total_relation` (`gte` means 1000 or more). The `search_catalog` tool says the same in its description and output schema.
