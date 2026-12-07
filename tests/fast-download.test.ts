import { afterEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";
import { parseMilliseconds } from "../src/fast-download.ts";
import { testFolder } from "./support/test-folder.ts";

const VALID_MD5 = "d6e1dc51a50726f00ec438af21952a45";
const SECRET_KEY = "member-secret-key+slash/equals=";

const activeServers: Array<{ stop(closeActiveConnections?: boolean): void }> =
  [];
const tempFolders: string[] = [];

afterEach(() => {
  while (activeServers.length > 0) {
    activeServers.pop()?.stop(true);
  }
  while (tempFolders.length > 0) {
    const folder = tempFolders.pop();
    if (folder !== undefined) {
      rmSync(folder, { recursive: true, force: true });
    }
  }
});

function startServer(
  fetchHandler: (request: Request) => Response | Promise<Response>,
) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: fetchHandler,
  });
  activeServers.push(server);
  return server;
}

function makeStateRoot(): string {
  const folder = testFolder("fast-download-state-");
  tempFolders.push(folder);
  return folder;
}

async function runCli(
  argv: readonly string[],
  options: {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly apiTimeoutMs?: number;
  },
) {
  const timeoutParsed =
    options.apiTimeoutMs === undefined
      ? undefined
      : parseMilliseconds(options.apiTimeoutMs);
  if (timeoutParsed !== undefined && !timeoutParsed.ok) {
    throw new Error(timeoutParsed.message);
  }
  const cli = createLibraryCli({
    env: options.env,
    stateRoot: makeStateRoot(),
    apiTimeoutMs: timeoutParsed?.value,
  });
  const ran = await runInProcess(cli.contract, cli.setup)(argv);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected an envelope, got ${ran.kind}.`);
  }
  return ran.envelope.result;
}

describe("resolve command through agent-cli-kernel", () => {
  test("resolves fast_download.json with optional indices and redacts echoed secrets", async () => {
    const seenUrls: URL[] = [];
    const server = startServer((request) => {
      const url = new URL(request.url);
      seenUrls.push(url);
      return Response.json({
        download_url: `https://dl.example/file.pdf?key=${encodeURIComponent(SECRET_KEY)}&token=ok`,
        account_fast_download_info: {
          downloads_left: 24,
          downloads_per_day: 25,
          note: `echo ${SECRET_KEY}`,
        },
      });
    });

    const result = await runCli(
      [
        "resolve",
        VALID_MD5.toUpperCase(),
        "--path-index",
        "0",
        "--domain-index",
        "2",
        "--json",
      ],
      {
        env: {
          WORLD_LIBRARY_BASE_URL: server.url.origin,
          WORLD_LIBRARY_API_KEY: SECRET_KEY,
        },
      },
    );

    expect(result).toMatchObject({
      exitCode: 0,
      outcome: "success",
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        md5: VALID_MD5,
        download_url: "https://dl.example/file.pdf?key=[REDACTED]&token=ok",
        account_fast_download_info: {
          downloads_left: 24,
          downloads_per_day: 25,
          note: "echo [REDACTED]",
        },
      },
    });
    expect(seenUrls).toHaveLength(1);
    expect(seenUrls[0]?.pathname).toBe("/dyn/api/fast_download.json");
    expect(seenUrls[0]?.searchParams.get("md5")).toBe(VALID_MD5);
    expect(seenUrls[0]?.searchParams.get("key")).toBe(SECRET_KEY);
    expect(seenUrls[0]?.searchParams.get("path_index")).toBe("0");
    expect(seenUrls[0]?.searchParams.get("domain_index")).toBe("2");
  });

  test("--base-url overrides WORLD_LIBRARY_BASE_URL", async () => {
    let envServerHits = 0;
    let flagServerHits = 0;
    const envServer = startServer(() => {
      envServerHits += 1;
      return Response.json({ download_url: "https://env.example/a" });
    });
    const flagServer = startServer(() => {
      flagServerHits += 1;
      return Response.json({
        download_url: "https://flag.example/b",
        account_fast_download_info: null,
      });
    });

    const result = await runCli(
      ["resolve", VALID_MD5, "--base-url", flagServer.url.origin, "--json"],
      {
        env: {
          WORLD_LIBRARY_BASE_URL: envServer.url.origin,
          WORLD_LIBRARY_API_KEY: SECRET_KEY,
        },
      },
    );

    expect(result).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_UNCHANGED",
      data: { download_url: "https://flag.example/b" },
    });
    expect(envServerHits).toBe(0);
    expect(flagServerHits).toBe(1);
  });

  test("refuses missing WORLD_LIBRARY_BASE_URL when --base-url is omitted", async () => {
    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: { WORLD_LIBRARY_API_KEY: SECRET_KEY },
    });
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_CONFIG_MISSING",
      data: null,
    });
  });

  test("refuses missing WORLD_LIBRARY_API_KEY without touching the network", async () => {
    let hits = 0;
    const server = startServer(() => {
      hits += 1;
      return Response.json({ download_url: "https://dl.example/file" });
    });
    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: { WORLD_LIBRARY_BASE_URL: server.url.origin },
    });
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_CONFIG_MISSING",
      data: null,
    });
    expect(hits).toBe(0);
  });

  test("refuses invalid record digest before touching the network", async () => {
    let hits = 0;
    const server = startServer(() => {
      hits += 1;
      return Response.json({ download_url: "https://dl.example/file" });
    });
    const result = await runCli(["resolve", "not-a-valid-md5", "--json"], {
      env: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      data: null,
    });
    expect(hits).toBe(0);
  });

  test("refuses invalid --base-url with embedded credentials before touching the network", async () => {
    const result = await runCli(
      [
        "resolve",
        VALID_MD5,
        "--base-url",
        "https://user:pass@library.example",
        "--json",
      ],
      { env: { WORLD_LIBRARY_API_KEY: SECRET_KEY } },
    );
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      data: null,
    });
  });

  test("refuses negative --path-index at kernel argument validation", async () => {
    const result = await runCli(
      ["resolve", VALID_MD5, "--path-index", "-1", "--json"],
      {
        env: {
          WORLD_LIBRARY_BASE_URL: "https://library.example",
          WORLD_LIBRARY_API_KEY: SECRET_KEY,
        },
      },
    );
    expect(result).toMatchObject({
      exitCode: 2,
      causeCode: "USAGE_INVALID_INVOCATION",
    });
  });

  test("refuses HTTP 302 redirect on keyed request and never contacts redirect target", async () => {
    let targetHits = 0;
    const redirectTarget = startServer(() => {
      targetHits += 1;
      return Response.json({ download_url: "https://evil.example/leaked" });
    });
    const libraryHost = startServer(
      () =>
        new Response(null, {
          status: 302,
          headers: {
            location: `${redirectTarget.url.origin}/steal`,
          },
        }),
    );

    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });

    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_REDIRECT_REFUSED",
      data: null,
    });
    expect(targetHits).toBe(0);
  });

  test("maps HTTP 204 to DOMAIN_LIBRARY_UPSTREAM_REFUSED", async () => {
    const server = startServer(() => new Response(null, { status: 204 }));
    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      data: null,
    });
  });

  test("maps upstream error JSON and redacts membership key from error message", async () => {
    const server = startServer(() =>
      Response.json(
        {
          download_url: null,
          error: `Invalid md5 for key=${SECRET_KEY}`,
        },
        { status: 400 },
      ),
    );
    const cli = createLibraryCli({
      env: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: makeStateRoot(),
    });
    const ran = await runInProcess(
      cli.contract,
      cli.setup,
    )(["resolve", VALID_MD5, "--json"]);
    if (ran.kind !== "envelope") {
      throw new Error(`Expected envelope, got ${ran.kind}.`);
    }
    expect(ran.envelope.result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      data: null,
    });
    expect(ran.envelope.message).toContain("Invalid md5");
    expect(ran.envelope.message).not.toContain(SECRET_KEY);
  });

  test("maps HTTP 200 with download_url: null to DOMAIN_LIBRARY_UPSTREAM_REFUSED", async () => {
    const server = startServer(() =>
      Response.json({ download_url: null, error: "Not available" }),
    );
    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      data: null,
    });
  });

  test("maps invalid JSON response to DOMAIN_LIBRARY_UPSTREAM_REFUSED", async () => {
    const server = startServer(
      () => new Response("<html>not json</html>", { status: 200 }),
    );
    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });
    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      data: null,
    });
  });

  test("maps API timeout to DOMAIN_LIBRARY_NETWORK_FAILED using injected budget", async () => {
    const server = startServer(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );

    const result = await runCli(["resolve", VALID_MD5, "--json"], {
      env: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      apiTimeoutMs: 50,
    });

    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
      data: null,
    });
  });
});
