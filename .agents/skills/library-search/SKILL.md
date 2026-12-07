---
name: library-search
description: Run the search-to-download workflow in the-world-library: search public catalogs for MD5 manifestations, confirm a match and format with the user, download the MD5-verified file to disk, or inspect unfinished downloads.
---

# Search to Download (`the-world-library`)

Run every CLI command from the repository root with `--json` and parse the single JSON envelope on stdout. Use `bun run start -- <command> --help` for full option details instead of guessing flags.

## Workflow

1. **Gather inputs.** Take `<query>` from the user's invocation (plus optional preferred format such as `epub` or `pdf`, optional `--source`, and optional destination `--out` path). Verify the CLI runs with `bun run start -- status --json` (`exitCode: 0`, `result.data.ready: true`).
2. **Search for MD5 manifestations.** Run:

   ```sh
   bun run start -- search "<query>" --only-with-md5 --limit 5 --json
   ```

   If `result.data.results` is empty, check `result.data.source_errors`, broaden the query, or rerun with a larger `--limit` (up to `20`). Done when you have candidate manifestations from `result.data.results[].manifestations[]`.
3. **Confirm the pick before spending quota.** Present a numbered list of the top matching manifestations showing title, author, year, format, size, and `md5`. Ask the user to confirm:
   - which numbered manifestation to download (or to run `resolve` only), and
   - the destination `--out` file or directory path if not already provided.

   Done when the user confirms a specific `md5` and `--out` path.
4. **Download directly (single quota call).** Run `download` directly rather than calling `resolve` first, because `download` resolves `/dyn/api/fast_download.json` internally:

   ```sh
   bun run start -- download <md5> --out <file-or-dir> --json
   ```

   Pass `--overwrite` only when the user explicitly approves replacing an existing file. Pass `--path-index <n>` or `--domain-index <n>` only when requested. Done when `exitCode` is `0`, `result.causeCode` is `SUCCESS_COMPLETED`, and you report `result.data.path`, `result.data.bytes`, and `result.data.account_fast_download_info`.
5. **Handle unconfirmed or unfinished state.** If `download` returns `DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED` or `DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED`, run `bun run start -- pending --json` and report each unfinished `operationId` and `destination` for manual inspection.

## Gotchas

- **Credentials live in `.env` (gitignored).** Copy `.env.example` to `.env` with `WORLD_LIBRARY_BASE_URL` and `WORLD_LIBRARY_API_KEY`; `bun run start` autoloads `.env`. Keep `.env` unread in agent sessions and keep `WORLD_LIBRARY_API_KEY` out of argv, logs, and chat.
- **No blind retries on `resolve` or `download`.** Each call to `/dyn/api/fast_download.json` can consume fast-download quota; inspect `result.causeCode` and `result.repairAction` before retrying.
- **Cause-code recovery:**
  - `DOMAIN_LIBRARY_CONFIG_MISSING`: ask the user to set `WORLD_LIBRARY_BASE_URL` and `WORLD_LIBRARY_API_KEY` in `.env` (or pass `--base-url`).
  - `DOMAIN_LIBRARY_REDIRECT_REFUSED`: update `WORLD_LIBRARY_BASE_URL` to the canonical host URL that responds without redirecting.
  - `DOMAIN_LIBRARY_DESTINATION_EXISTS`: ask for a different `--out` path or explicit permission to pass `--overwrite`.
  - `DOMAIN_LIBRARY_DIGEST_MISMATCH`: the temporary file was deleted and `--out` is untouched; try another `--domain-index` or confirm the `md5`.
- **Polite Pool:** optional `WORLD_LIBRARY_MAILTO` in `.env` is sent in `User-Agent` and `mailto` to Crossref and OpenAlex during `search`.
