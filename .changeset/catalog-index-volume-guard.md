---
"the-world-library": patch
---

`mise run index:start` and `index:restart` now refuse when the volume holding the Catalog Index data dir is not mounted, whichever `/Volumes/<name>` that is. The data dir comes from `WORLD_LIBRARY_DATA_DIR` in the shell, then `.env`, else the new default `/Volumes/CatalogIndex/elastic-data`, which `compose.yaml` now shares. Each refusal names the volume and a Repair line.
