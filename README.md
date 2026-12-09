# `the-world-library`

A Bun front-door command-line tool on `agent-cli-kernel` for resolving fast-download links and saving MD5-verified library files.

Source packet: `https://github.com/nathanvale/the-world-library`

## Commands

```sh
bun install --frozen-lockfile
bun run start -- --help
bun run start -- status
bun run start -- search "<query>" [--language en] [--extension pdf] [--content-type book_nonfiction] [--year-from 2000] [--year-to 2025] [--limit 10] [--offset 0] [--index-url <url>] [--json]
bun run start -- record <id> [--index-url <url>] [--json]
bun run start -- resolve <md5> [--path-index <n>] [--domain-index <n>] [--base-url <url>] [--json]
bun run start -- download <md5> --out <path> [--path-index <n>] [--domain-index <n>] [--base-url <url>] [--overwrite] [--json]
bun run start -- pending [--json]
bun run mcp -- --host 127.0.0.1 --port 8787
bun run check
```

### MCP tools

`bun run mcp` exposes five tools over Streamable HTTP (`POST /mcp`, health check at `GET /health`, and signed file downloads at `GET /files/<subpath>`):

- `search_catalog` - Search the bibliographic catalog index.
- `get_catalog_record` - Read one normalized catalog record by identifier (for example `md5:<32-hex>`).
- `list_pending_downloads` - List unfinished library file downloads recorded in local state.
- `resolve_fast_download` - Resolve a fast-download link and account quota for a 32-hex MD5 record digest.
- `download_library_file` - Resolve a fast-download link, download and MD5-verify the file into `WORLD_LIBRARY_DOWNLOAD_DIR`, and return a short-lived signed HTTPS `file_url` (`GET /files/<subpath>`).

## Environment

Copy `.env.example` to `.env` (gitignored) and fill in your values; `bun run start` autoloads `.env` from the working directory:

```sh
cp .env.example .env
```

- `WORLD_LIBRARY_INDEX_URL` - Read-only Elasticsearch Catalog Index base URL (default `http://127.0.0.1:9200`, overridable via `--index-url`).
- `WORLD_LIBRARY_INDEX_NAME` - Elasticsearch index pattern to query (default `aarecords__*`).
- `WORLD_LIBRARY_MCP_HOST` - Bind host for Streamable HTTP MCP server (default `127.0.0.1`).
- `WORLD_LIBRARY_MCP_PORT` - Bind port for Streamable HTTP MCP server (default `8787`).
- `WORLD_LIBRARY_MCP_URL` - Remote Streamable HTTP MCP endpoint used by `.mcp.json` and signed download links (default `https://books-mcp.nathanvale.com/mcp`).
- `WORLD_LIBRARY_MCP_KEY` - Optional Bearer key required on `POST /mcp` (`Authorization: Bearer <key>`) when set in the server environment (`GET /health` remains open).
- `WORLD_LIBRARY_DOWNLOAD_DIR` - Required directory confining MCP `download_library_file` writes (relative filenames and subpaths resolve inside it; traversal and symlinks outside it are refused).
- `WORLD_LIBRARY_BASE_URL` - Library Host base `http://` or `https://` URL (overridable via `--base-url`).
- `WORLD_LIBRARY_API_KEY` - Membership Key sent only to `/dyn/api/fast_download.json` (never accepted on argv, never sent to Download Servers, and redacted from all output and errors).
- `WORLD_LIBRARY_STATE_DIR` - Optional override for the local state folder used by `download` and `pending`.

## MCP setup (server and client)

The setup splits into two halves: the always-on stack on `mac-mini` (Elasticsearch + Streamable HTTP MCP server + Cloudflare Tunnel) and thin HTTP client configs on any machine.

### `mise` tasks (`.config/mise.toml`)

Root `mise.toml` pins `bun = "1.4.5"` (zero-trust, enforced by `scripts/check-toolchain.ts`). All operational tasks live in `.config/mise.toml` and load automatically when you run `mise run <task>` from the repo root:

| Task | Where | Purpose |
| :--- | :--- | :--- |
| `mise run mcp:start` | Server / Local | Run the Streamable HTTP MCP server in the foreground on `127.0.0.1:8787` |
| `mise run mcp:install` | Server (`mac-mini`) | Write and load `~/Library/LaunchAgents/com.user.world-library-mcp.plist` and verify `/health` |
| `mise run mcp:uninstall` | Server (`mac-mini`) | Unload and remove `com.user.world-library-mcp` from `launchd` |
| `mise run mcp:restart` | Server (`mac-mini`) | Restart `com.user.world-library-mcp` and verify local `/health` |
| `mise run mcp:status` | Server (`mac-mini`) | Show `launchd` service state and local `/health` |
| `mise run mcp:logs` | Server (`mac-mini`) | Show the last 50 lines of `~/Library/Logs/world-library-mcp.{out,err}.log` |
| `mise run mcp:health` | Client / Server | Check `GET /health` against `https://books-mcp.nathanvale.com` (or `WORLD_LIBRARY_MCP_URL`) |
| `mise run mcp:verify` | Client / Server | Verify `/health` (`200`), unauthenticated `/mcp` (`401`), and authenticated `tools/list` (`200`) |
| `mise run index:start` | Server (`mac-mini`) | Start the `elasticsearch` Docker container and wait for `_cluster/health` |
| `mise run index:restart` | Server (`mac-mini`) | Restart the `elasticsearch` Docker container and wait for `_cluster/health` |
| `mise run index:health` | Server (`mac-mini`) | Query Elasticsearch `_cluster/health` on `127.0.0.1:9200` |
| `mise run index:count` | Server (`mac-mini`) | Show total record count and per-shard breakdown for `aarecords__*` |

### Secrets via `credentials` (preferred over `.env`)

Prefer injecting `WORLD_LIBRARY_API_KEY` and `WORLD_LIBRARY_MCP_KEY` at runtime through `/usr/local/bin/credentials` (from `agent-credentials`) instead of storing plaintext keys in `.env`:

```sh
/usr/local/bin/credentials exec --label <secret-label> --program /opt/homebrew/bin/mise -- run mcp:verify
```

### Server setup (`mac-mini`)

Three services back `the-world-library` on `mac-mini`:

1. **Catalog index (Elasticsearch):** Runs via Docker Compose in `~/code/annas-archive-outer/annas-archive` (override `WORLD_LIBRARY_ES_COMPOSE_DIR` if moved), storing index data on `/Volumes/LibraryData/allthethings-elastic-data` and listening on `http://127.0.0.1:9200`. Manage with `mise run index:start`, `mise run index:restart`, `mise run index:health`, and `mise run index:count`.
2. **MCP server (`com.user.world-library-mcp`):** Always-on `launchd` user agent running `scripts/mcp-server.ts --host 127.0.0.1 --port 8787`.
   - Install pinned Bun and dependencies: `mise install && bun install --frozen-lockfile`.
   - Configure non-secret values (`WORLD_LIBRARY_INDEX_URL`, `WORLD_LIBRARY_INDEX_NAME`, `WORLD_LIBRARY_MCP_URL=https://books-mcp.nathanvale.com/mcp`, `WORLD_LIBRARY_DOWNLOAD_DIR=/Users/server/Downloads/world-library`) and secrets (`WORLD_LIBRARY_API_KEY`, `WORLD_LIBRARY_MCP_KEY` via `/usr/local/bin/credentials` once installed on `mac-mini`, or a `chmod 600` `.env` file in the meantime).
   - Install, restart, inspect, or remove the `launchd` service:

```sh
mise run mcp:install
mise run mcp:status
mise run mcp:restart
mise run mcp:logs
mise run mcp:uninstall
```

3. **Cloudflare Tunnel (`com.user.ovis-cloudflare`):** Shared host-level `launchd` tunnel managed outside this repo; routes public HTTPS traffic for `https://books-mcp.nathanvale.com` to `http://127.0.0.1:8787`.

### Client setup (MacBook / any agent harness)

- **Claude Code / VS Code / Cursor:** Uses the committed `.mcp.json` at the repo root (`${WORLD_LIBRARY_MCP_URL:-https://books-mcp.nathanvale.com/mcp}` + `Authorization: Bearer ${WORLD_LIBRARY_MCP_KEY}`).
- **Antigravity:** Register the single remote HTTP entry in `~/.gemini/config/mcp_config.json` with `url: "https://books-mcp.nathanvale.com/mcp"` and `headers.Authorization`. After editing `mcp_config.json`, restart Antigravity so the session reloads the updated URL.
- **Verify from any client:**

```sh
mise run mcp:health
/usr/local/bin/credentials exec --label <mcp-key-label> --program /opt/homebrew/bin/mise -- run mcp:verify
```

### Changing the domain or Bearer key

1. Update the Cloudflare Tunnel hostname and `WORLD_LIBRARY_MCP_URL` (or secret in `agent-credentials`) on `mac-mini`, then run `mise run mcp:restart`.
2. Update client config (`~/.gemini/config/mcp_config.json` for Antigravity; env or `.mcp.json` defaults for other harnesses) and restart Antigravity.
3. Run `mise run mcp:verify` to confirm `/health` (`200`), unauthenticated `/mcp` (`401`), and authenticated `tools/list` (`200`).

## Adding a command

Declare it in `src/commands.ts` and add it to the `commands` list there.
`src/cli.ts` hands that list to the kernel, which parses input, routes, and
prints the result.

## The kernel

The kernel repository owns the kernel. `package.json` pins it to one kernel
commit, and an install places it under `node_modules/`. Do not edit it there:
change the kernel in the kernel repository.

A command gets an add-on's capability only when `installedAddons` in
`src/commands.ts` lists it. The add-ons ship under `agent-cli-kernel/addons/`.
