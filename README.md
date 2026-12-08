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
bun run mcp -- --transport http --host 127.0.0.1 --port 8787
bun run mcp -- --transport stdio
bun run check
```

## Environment

Copy `.env.example` to `.env` (gitignored) and fill in your values; `bun run start` autoloads `.env` from the working directory:

```sh
cp .env.example .env
```

- `WORLD_LIBRARY_INDEX_URL` - Read-only Elasticsearch Catalog Index base URL (default `http://127.0.0.1:9200`, overridable via `--index-url`).
- `WORLD_LIBRARY_INDEX_NAME` - Elasticsearch index pattern to query (default `aarecords__*`).
- `WORLD_LIBRARY_MCP_HOST` - Bind host for Streamable HTTP MCP server (default `127.0.0.1`).
- `WORLD_LIBRARY_MCP_PORT` - Bind port for Streamable HTTP MCP server (default `8787`).
- `WORLD_LIBRARY_BASE_URL` - Library Host base `http://` or `https://` URL (overridable via `--base-url`).
- `WORLD_LIBRARY_API_KEY` - Membership Key sent only to `/dyn/api/fast_download.json` (never accepted on argv, never sent to Download Servers, and redacted from all output and errors).
- `WORLD_LIBRARY_STATE_DIR` - Optional override for the local state folder used by `download` and `pending`.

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
