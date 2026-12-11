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

```bash
bun run build
```

```bash
hc run --bg --name books-web --cwd "$PWD" bun --env-file=<path to .env holding WORLD_LIBRARY_MCP_KEY> serve.ts
```

Open <http://localhost:3018>. `bun run dev` starts the Vite dev server on port 3017 with the same environment rule.

## Checks

```bash
bun run typecheck
```

```bash
bun run test
```
