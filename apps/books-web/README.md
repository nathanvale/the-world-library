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

## Household file

Readers sign in through Cloudflare Access. books-web checks the signed token Access sends (`Cf-Access-Jwt-Assertion`) and greets the reader whose email it names. Each reader has their own chats, borrowed books and reader card. A request with no valid token is sent to the public address to sign in, so the home network address never shows anyone's chats.

The household file lives at `~/.config/nathanvale.com/books-web/household.json` (or `BOOKS_WEB_HOUSEHOLD`). It stays out of the repository because it holds the readers' emails:

```json
{
  "teamDomain": "team.cloudflareaccess.com",
  "audience": "<the Access application AUD tag>",
  "publicOrigin": "https://books.example.com",
  "readers": [{ "id": "melanie", "name": "Melanie", "email": "melanie@example.com" }]
}
```

Each reader's files live in `~/.local/state/nathanvale.com/books-web/readers/<id>/`: `card.json` (the reader card, book facts only), `shelf.json` (borrowed books), `visits.json`, and an optional `note.md` with `note.png`, shown once on the reader's first visit. For `bun run dev`, set `BOOKS_WEB_DEV_READER=<id>` to be that reader without Access; the server refuses to start with it set.

## Book files

The catalogue's format label is sometimes wrong (a scanned PDF listed as EPUB). books-web reads the first bytes of each fetched file and, when they say PDF or EPUB, names and types the download by that instead, logging the correction.

## Link previews

Share copies `/share/<md5>`. That path must skip the Cloudflare Access sign-in, so the account has a bypass Access application for `<public host>/share` with an Everyone policy. The tunnel also checks the Access sign-in for the host, so `~/.cloudflared/mac-mini.yml` on the Mini has a rule for this path alone, placed before the host's main rule and without `access`:

```yaml
- hostname: bestiebot.nathanvale.com
  path: ^/share/[0-9a-f]{32}(/cover\.jpg)?$
  service: http://127.0.0.1:3018
```

Check it with `cloudflared tunnel --config ~/.cloudflared/mac-mini.yml ingress validate`, then restart `com.user.mac-mini-cloudflared`. Without it the tunnel answers an empty 403.

books-web answers it before the sign-in check: a link previewer (Messages, WhatsApp, Slack) gets a page with the book's title, author and cover (`/share/<md5>/cover.jpg`); anyone else is sent to `/works/<md5>`, which needs a sign-in.

## Checks

```bash
bun run typecheck
```

```bash
bun run test
```
