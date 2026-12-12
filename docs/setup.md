# Set up `the-world-library` on a new machine

This guide walks you through setting up `the-world-library` as a client on a workstation or as the MCP server on `mac-mini`.

## Prerequisites

Install these tools on the machine before you start:

- `mise` (version `2026.11.13` or newer) to install the pinned `bun` runtime (`1.4.5`).
- `git` to clone the repository.
- Docker (server host only) to run the Elasticsearch catalog container.

## Install `credentials` on a new machine (manual)

`the-world-library` prefers `/usr/local/bin/credentials` from `agent-credentials` over plaintext `.env` files. Because `agent-credentials` enforces a root-owned trust anchor, `mise` does not install it automatically. Complete these manual steps on any machine that needs secret injection:

1. Clone `nathanvale/agent-credentials` onto the machine.
2. Build and install the root-owned binary and wrapper by following `docs/trust-anchor.md` in `agent-credentials`.
3. Confirm that `/usr/local/bin/credentials` exists and is owned by `root:wheel`.
4. Add policy access rules for `WORLD_LIBRARY_MCP_KEY` (clients and server) and `WORLD_LIBRARY_API_KEY` (server and direct CLI downloads).

If you only need a thin MCP client in Antigravity, you can skip this section and put the Bearer header directly in `~/.gemini/config/mcp_config.json`.

## Set up a client machine

Use these steps to connect a workstation to the remote MCP server at `https://books-mcp.nathanvale.com/mcp`.

1. Clone the repository and install its toolchain:

```sh
git clone https://github.com/nathanvale/the-world-library.git
cd the-world-library
mise install
bun install --frozen-lockfile
```

2. Configure your agent harness:
   - For Claude Code, VS Code, or Cursor, keep the committed `.mcp.json` at the repository root and inject `WORLD_LIBRARY_MCP_KEY` at launch.
   - For Antigravity, add the `the-world-library` entry to `~/.gemini/config/mcp_config.json` with `url` set to `https://books-mcp.nathanvale.com/mcp` and `headers.Authorization` set to `Bearer <key>`.
   - After you edit `~/.gemini/config/mcp_config.json`, restart Antigravity so active sessions load the new entry.

3. Verify the remote server from the repository root:

```sh
mise run mcp:health
/usr/local/bin/credentials exec --label <mcp-key-label> --program /opt/homebrew/bin/mise -- run mcp:verify
```

`mise run mcp:health` prints `{"ok":true,"service":"the-world-library-mcp","version":"0.1.0"}`. `mise run mcp:verify` confirms HTTP `200` on `/health`, HTTP `401` on an unauthenticated `POST /mcp`, and HTTP `200` with all five tools on an authenticated `tools/list` request.

## Set up the server host (`mac-mini`)

Use these steps to run the Elasticsearch catalog and the `launchd` MCP server on `mac-mini`.

1. Clone the repository and install its toolchain:

```sh
git clone https://github.com/nathanvale/the-world-library.git
cd the-world-library
mise install
bun install --frozen-lockfile
```

2. Mount the Catalog Index volume at `/Volumes/CatalogIndex` and start Elasticsearch:

```sh
mise run index:start
mise run index:health
```

`mise run index:start` finds the Catalog Index data dir (`WORLD_LIBRARY_DATA_DIR` from the shell, then from `.env`, else `/Volumes/CatalogIndex/elastic-data`), refuses with a Repair line when the `/Volumes/<name>` volume it sits on is not mounted, then starts this repository's `compose.yaml` `elasticsearch` service (`ES_NODE_PROCESSORS=6`), and waits until `http://127.0.0.1:9200/_cluster/health` responds.

3. Provide the server environment:
   - Set non-secret values: `WORLD_LIBRARY_INDEX_URL=http://127.0.0.1:9200`, `WORLD_LIBRARY_INDEX_NAME=aarecords__*`, `WORLD_LIBRARY_MCP_HOST=127.0.0.1`, `WORLD_LIBRARY_MCP_PORT=8787`, `WORLD_LIBRARY_MCP_URL=https://books-mcp.nathanvale.com/mcp`, and `WORLD_LIBRARY_DOWNLOAD_DIR`, the Library Archive, at `$HOME/.local/share/nathanvale.com/the-world-library/books` (create it first), and `WORLD_LIBRARY_DATA_DIR=/Volumes/CatalogIndex/elastic-data` (read from `.env` by both `compose.yaml` and the `index:start` guard). Write the absolute path, with your home folder spelled out, in the repository `.env`: the `launchd` plist does not expand `$HOME`. Keep it on the internal disk: on a removable volume, `launchd`-run `bun` waits on a macOS privacy prompt that nobody sees, and downloads hang. See [ADR 0002](adr/mcp-server-library-archive.md).
   - Inject `WORLD_LIBRARY_API_KEY` and `WORLD_LIBRARY_MCP_KEY` through `/usr/local/bin/credentials` once installed on `mac-mini`. Until you complete that migration, place them in a `chmod 600` `.env` file in the repository root.

4. Install and start the `launchd` user agent (`com.user.world-library-mcp`):

```sh
mise run mcp:install
mise run mcp:status
```

`mise run mcp:install` writes `~/Library/LaunchAgents/com.user.world-library-mcp.plist`, loads it into `gui/$(id -u)`, and checks `http://127.0.0.1:8787/health`. To remove the service later, run `mise run mcp:uninstall`.

5. Confirm that the host-level Cloudflare Tunnel (`com.user.mac-mini-cloudflared`, `~/.cloudflared/mac-mini.yml`, managed outside this repository) routes `https://books-mcp.nathanvale.com` to `http://127.0.0.1:8787`.

6. Verify the public endpoint:

```sh
mise run mcp:health
```

7. Install the household books website (`apps/books-web`) as the `launchd` agent `com.user.books-web`:

```sh
mise run books-web:install
```

It builds the app, serves it on port 3018 with the repository `.env`, and restarts it at login and on exit. Its chat agents run Claude Code under this host's `claude auth` login. To remove it, run `mise run books-web:uninstall`.

## Change the MCP domain or Bearer key

Follow these steps when you rename the Cloudflare hostname or rotate `WORLD_LIBRARY_MCP_KEY`:

1. Update the Cloudflare Tunnel hostname on `mac-mini`.
2. Update `WORLD_LIBRARY_MCP_URL` or the rotated secret on `mac-mini`, then run `mise run mcp:restart`.
3. Update `~/.gemini/config/mcp_config.json` on each Antigravity client and restart Antigravity.
4. Run `mise run mcp:verify` from a client machine to confirm `/health`, `401` rejection, and authenticated `tools/list`.
