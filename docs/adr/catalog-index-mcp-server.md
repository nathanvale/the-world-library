# 0001. Single-repo appliance and split authentication

Date: 2026-12-10
Status: Accepted

Decision 2's permanent downloads (the Library Archive) moved to the internal disk: see [0002](mcp-server-library-archive.md).

## Context

`the-world-library` started as a CLI and MCP server that borrowed its Elasticsearch container definition from a separate `annas-archive-outer` checkout on `mac-mini`. That split left the catalog engine outside version control in this repository and kept `ES_NODE_PROCESSORS=1`, throttling search and bulk indexing on a 14-core host.

Adding a private browser chat UI at `books.nathanvale.com` for two household users (Nathan and Melanie) also introduced a second authentication boundary alongside agent MCP clients at `books-mcp.nathanvale.com`.

## Decision

1. **Single-repo deployment unit:** `the-world-library` owns `docker/catalog-index.Dockerfile`, `compose.yaml` (`ES_NODE_PROCESSORS=6`, 12 GB JVM heap, 20 GB container limit, HTTP healthcheck), and the operational `mise` tasks in `.config/mise.toml`.
2. **External state and host ingress boundaries:** Catalog data (`WORLD_LIBRARY_DATA_DIR`, default `/Volumes/CatalogIndex/elastic-data` on the T7) and permanent downloads (`/Volumes/LibraryData/books/`) stay outside the repository on external drives; `index:start` and `index:restart` refuse when the volume holding the catalog data is not mounted, guarding against unmounted-drive boot races. The shared Cloudflare Tunnel (`com.user.mac-mini-cloudflared`, `~/.cloudflared/mac-mini.yml`) stays host-owned because it also routes Home Assistant (`ha.nathanvale.com`).
3. **Split authentication surfaces:** `books.nathanvale.com` (hosted via `herder-core` running Gemini CLI against the local MCP server) is gated by a Cloudflare Access email allowlist for Nathan and Melanie with zero login code in the app. `books-mcp.nathanvale.com` remains on Bearer authentication (`WORLD_LIBRARY_MCP_KEY`) so headless agents are not blocked by interactive browser login.
4. **Secret custody:** Runtime secrets (`WORLD_LIBRARY_API_KEY` and `WORLD_LIBRARY_MCP_KEY`) migrate off plaintext `.env` files onto `/usr/local/bin/credentials exec` once `agent-credentials` ships a root-owned install path for `mac-mini`.

## Consequences

- `annas-archive-outer` is no longer needed on `mac-mini` once the container cuts over to `compose.yaml`.
- Multi-core Elasticsearch thread pools speed up both live catalog search and bulk metadata imports while leaving half of `mac-mini`'s cores free for other agent work.
- Keeping `com.user.mac-mini-cloudflared` host-owned prevents uninstalling `the-world-library` from breaking unrelated services.
