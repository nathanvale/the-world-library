---
name: setup-mcp
description: Wire and verify the-world-library Streamable HTTP MCP server in an agent harness using project-scoped .mcp.json with Bearer auth. Use when asked to configure, connect, or troubleshoot the MCP server in Claude Code, VS Code, Cursor, Codex, or Antigravity.
---

# Set up `the-world-library` MCP server

## Canonical configuration

This repository commits a project-scoped [`.mcp.json`](../../../.mcp.json) pointing to the always-on Streamable HTTP server with Bearer auth via environment variable expansion:

```json
{
  "mcpServers": {
    "the-world-library": {
      "type": "http",
      "url": "${WORLD_LIBRARY_MCP_URL:-https://books-mcp.nathanvale.com/mcp}",
      "headers": {
        "Authorization": "Bearer ${WORLD_LIBRARY_MCP_KEY}"
      }
    }
  }
}
```

Never hardcode `WORLD_LIBRARY_MCP_KEY` or `WORLD_LIBRARY_API_KEY` into `.mcp.json` or any tracked file. Consumers do not need a local clone, Bun, or `WORLD_LIBRARY_API_KEY`.

## 1. Detect the harness and wire the config

- **Claude Code / VS Code**: Auto-discovers `.mcp.json` at the repo root (VS Code also reads `.vscode/mcp.json`). Export `WORLD_LIBRARY_MCP_KEY` in the shell environment before launching the harness, then approve the workspace trust / MCP prompt.
- **Cursor**: Mirror `.mcp.json` into `.cursor/mcp.json` keeping `${WORLD_LIBRARY_MCP_KEY}` in the environment.
- **Antigravity**: Register the single remote HTTP entry in `~/.gemini/config/mcp_config.json` (`url` + `headers.Authorization`). Restart Antigravity after editing `mcp_config.json` so active sessions pick up the change.
- **Codex / other harnesses**: Register the same Streamable HTTP URL (`https://books-mcp.nathanvale.com/mcp`, or `$WORLD_LIBRARY_MCP_URL`) and `Authorization: Bearer $WORLD_LIBRARY_MCP_KEY` header in that harness's MCP configuration.
- **Secret delivery**: Prefer injecting `WORLD_LIBRARY_MCP_KEY` through `/usr/local/bin/credentials exec` (`agent-credentials`) rather than storing plaintext keys in `.env`.

## 2. Downloading files to any client machine

`download_library_file` downloads, MD5-verifies, and saves the file on the server inside `WORLD_LIBRARY_DOWNLOAD_DIR`, then returns a short-lived HMAC-signed HTTPS `file_url` (and `resource_link`) at `GET /files/<subpath>?exp=...&sig=...`.

- A human in chat can click `file_url` directly in a browser to download the verified file.
- An agent on any machine can fetch it into any local folder with `curl -fL "<file_url>" -o "<destination>"` (no secret key required in the command).

## 3. Verify readiness

Confirm health, auth enforcement, and the `tools/list` handshake using the `mise` tasks in `.config/mise.toml` (without printing secret values):

```sh
mise run mcp:health
/usr/local/bin/credentials exec --label <mcp-key-label> --program /opt/homebrew/bin/mise -- run mcp:verify
```

Or run the checks directly with `curl`:

```sh
URL="${WORLD_LIBRARY_MCP_URL:-https://books-mcp.nathanvale.com/mcp}"
BASE="${URL%/mcp}"

curl -sf "$BASE/health"
echo ""
curl -sf -X POST "$URL" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $WORLD_LIBRARY_MCP_KEY" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Expected:

- `GET /health` returns `200` with `{"ok":true,"service":"the-world-library-mcp",...}`.
- Unauthenticated `POST /mcp` returns `401` when `WORLD_LIBRARY_MCP_KEY` is configured on the server.
- Authenticated `tools/list` returns all five tools: `search_catalog`, `get_catalog_record`, `list_pending_downloads`, `resolve_fast_download`, and `download_library_file`.
