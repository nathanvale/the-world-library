# books-web

Melanie's books chat website: search the catalog by typing, see books as cards, download one to the device. First, unstyled version for [issue #17](https://github.com/nathanvale/the-world-library/issues/17).

## Stack

- TanStack Start for routing, server rendering and server functions.
- TanStack Redact in place of React at runtime (client and server). Code keeps importing `react`; the `redact()` Vite plugin swaps the runtime.
- Tailwind v4 through `@tailwindcss/vite`, layout classes only for now.
- herdr-core (`hc`) keeps the server process alive in a terminal.

## Engine

Server functions in `src/book-server.ts` call the MCP tools at `https://books-mcp.nathanvale.com/mcp` (`search_catalog`, `download_library_file`). `WORLD_LIBRARY_MCP_KEY` is read only on the server; the browser bundle never sees it. `WORLD_LIBRARY_MCP_URL` overrides the address.

## Run it

On the server host (the Mac Mini), from the repository root, install the `launchd` agent `com.user.books-web`. It builds the app, starts `serve.ts` with the repository `.env`, and restarts it at login and whenever it exits:

```bash
mise run books-web:install
```

Open <http://localhost:3018> on that host. `BOOKS_WEB_ENV_FILE` (default: the repository `.env`, which must hold `WORLD_LIBRARY_MCP_KEY`) and `BOOKS_WEB_PORT` (default 3018) override the defaults. Logs go to `~/Library/Logs/books-web.{out,err}.log`. `mise run books-web:uninstall` removes the agent.

For a try-out without `launchd`, `bun run dev` starts the Vite dev server on port 3017; set `BOOKS_WEB_ENV_FILE` to the `.env` path and pass the same file with `bun --env-file`.

## Checks

```bash
bun run typecheck
```

```bash
bun run test
```
