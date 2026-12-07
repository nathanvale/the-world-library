# `the-world-library`

A Bun front-door command-line tool on `agent-cli-kernel` for resolving fast-download links and saving MD5-verified library files.

Source packet: `https://github.com/nathanvale/the-world-library`

## Commands

```sh
bun install --frozen-lockfile
bun run start -- --help
bun run start -- status
bun run start -- resolve <md5> [--path-index <n>] [--domain-index <n>] [--base-url <url>] [--json]
bun run start -- download <md5> --out <path> [--path-index <n>] [--domain-index <n>] [--base-url <url>] [--overwrite] [--json]
bun run start -- pending [--json]
bun run check
```

## Environment

Ambient `.env` loading from the working directory is disabled (`env = false` in `bunfig.toml` and `--no-env-file` in `bun run start`). Pass configuration explicitly in the process environment:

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
