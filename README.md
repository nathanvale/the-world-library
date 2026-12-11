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

## MCP setup and `mise` tasks

Follow [docs/setup.md](docs/setup.md) for step-by-step setup on a new client machine, on `mac-mini`, or when installing the root-owned `credentials` binary.

Root `mise.toml` pins `bun = "1.4.5"` with zero-trust rules enforced by `scripts/check-toolchain.ts`. Operational tasks live in `.config/mise.toml` and load automatically from the repository root:

| Task | Host | Purpose |
| :--- | :--- | :--- |
| `mise run mcp:start` | Server or local | Run the Streamable HTTP MCP server in the foreground on `127.0.0.1:8787` |
| `mise run mcp:install` | Server (`mac-mini`) | Write and load `~/Library/LaunchAgents/com.user.world-library-mcp.plist` and check `/health` |
| `mise run mcp:uninstall` | Server (`mac-mini`) | Unload and remove `com.user.world-library-mcp` from `launchd` |
| `mise run mcp:restart` | Server (`mac-mini`) | Restart `com.user.world-library-mcp` and check local `/health` |
| `mise run mcp:status` | Server (`mac-mini`) | Print `launchd` status and local `/health` |
| `mise run mcp:logs` | Server (`mac-mini`) | Print the last 50 lines of `~/Library/Logs/world-library-mcp.{out,err}.log` |
| `mise run mcp:health` | Client or server | Check `GET /health` against `https://books-mcp.nathanvale.com` |
| `mise run mcp:verify` | Client or server | Check `/health` (`200`), unauthenticated `/mcp` (`401`), and authenticated `tools/list` (`200`) |
| `mise run mcp:journey` | Client or server | Run the agent journey end to end (search, record, download, signed file link MD5, tampered-link refusal, no pending downloads) and print per-step times; uses one fast download |
| `mise run index:start` | Server (`mac-mini`) | Verify the volume holding the Catalog Index data dir (`WORLD_LIBRARY_DATA_DIR`, default `/Volumes/CatalogIndex/elastic-data`) is mounted, start `compose.yaml` `elasticsearch`, and wait for health |
| `mise run index:stop` | Server (`mac-mini`) | Stop `compose.yaml` `elasticsearch` cleanly |
| `mise run index:restart` | Server (`mac-mini`) | Verify the Catalog Index data dir's volume is mounted, restart `compose.yaml` `elasticsearch`, and wait for health |
| `mise run index:health` | Server (`mac-mini`) | Print Elasticsearch `_cluster/health` from `127.0.0.1:9200` |
| `mise run index:count` | Server (`mac-mini`) | Print total record count and per-shard breakdown for `aarecords__*` |

## Adding a command

Declare it in `packages/the-world-library/src/commands.ts` and add it to the `commands` list there.
`packages/the-world-library/src/cli.ts` hands that list to the kernel, which parses input, routes, and
prints the result.

## The kernel

The kernel repository owns the kernel. `package.json` pins it to one kernel
commit, and an install places it under `node_modules/`. Do not edit it there:
change the kernel in the kernel repository.

A command gets an add-on's capability only when `installedAddons` in
`packages/the-world-library/src/commands.ts` lists it. The add-ons ship under `agent-cli-kernel/addons/`.
