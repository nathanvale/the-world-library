---
name: library-search
description: Search public bibliographic catalogs for book MD5 manifestations, resolve a fast-download link, save an MD5-verified library file to disk, or inspect unfinished downloads through the-world-library CLI.
---

# Library Search End-to-End

Run every command from the repository root with `--json` and parse the single JSON envelope on stdout. Check `bun run start -- <command> --help` for full option details instead of guessing flags.

## Workflow

1. **Verify CLI readiness.** Run `bun run start -- status --json`. Done when `exitCode` is `0` and `result.data.ready` is `true`.
2. **Search catalogs for an MD5.** Run:

   ```sh
   bun run start -- search "<query>" --only-with-md5 --limit 5 --json
   ```

   Use `--source <name>` (repeatable) to narrow sources, or drop `--only-with-md5` when you only need bibliographic leads (DOI, ISBN, Open Library key). Check `result.data.source_errors` for any timed-out source before concluding a book is missing. Done when you have selected one 32-hex `md5` from `result.data.results[].manifestations[]` matching the requested title, author, year, and format (`epub`, `pdf`, `mobi`, etc.).
3. **Fulfill without burning double quota.**
   - **Inspect link or quota only:** run `bun run start -- resolve <md5> --json` (read-only; returns `download_url` and `account_fast_download_info`).
   - **Save file to disk:** run `download` directly, since `download` resolves the link internally and saves you a second quota-bearing call:

     ```sh
     bun run start -- download <md5> --out <file-or-dir> --json
     ```

   Pass `--overwrite` only when intentionally replacing an existing file. Pass `--path-index <n>` or `--domain-index <n>` if the caller asks for a specific collection or download server. Done when `exitCode` is `0`, `result.causeCode` is `SUCCESS_COMPLETED`, and the saved file exists at `result.data.path`.
4. **Check unfinished state on any unconfirmed write.** If `download` returns `DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED` or `DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED`, run `bun run start -- pending --json` and inspect the reported `destination` path by hand before writing there again.

## Gotchas

- **Credentials live in `.env` (gitignored).** Copy `.env.example` to `.env` and fill in `WORLD_LIBRARY_BASE_URL` and `WORLD_LIBRARY_API_KEY`; `bun run start` autoloads `.env`. Keep `.env` unread in agent sessions and keep `WORLD_LIBRARY_API_KEY` out of argv, logs, and chat.
- **No blind retries on `resolve` or `download`.** Every call to `/dyn/api/fast_download.json` can consume fast-download quota; read `result.causeCode` and `result.repairAction` before rerunning.
- **Refusal handling by cause code:**
  - `DOMAIN_LIBRARY_CONFIG_MISSING`: set `WORLD_LIBRARY_BASE_URL` and `WORLD_LIBRARY_API_KEY` in `.env` (or pass `--base-url`).
  - `DOMAIN_LIBRARY_REDIRECT_REFUSED`: update `WORLD_LIBRARY_BASE_URL` to the canonical host URL that responds without redirecting.
  - `DOMAIN_LIBRARY_DESTINATION_EXISTS`: pick a new `--out` path or pass `--overwrite`.
  - `DOMAIN_LIBRARY_DIGEST_MISMATCH`: the temporary file was deleted and `--out` is untouched; retry with another `--domain-index` or verify the `md5`.
- **Polite Pool:** set optional `WORLD_LIBRARY_MAILTO` in `.env` to send a contact address in `User-Agent` and `mailto` to Crossref and OpenAlex during `search`.
