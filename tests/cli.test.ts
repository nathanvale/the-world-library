import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "./support/test-folder.ts";

setDefaultTimeout(30_000);

const cli = join(import.meta.dirname, "../src/cli.ts");
const repoBunfig = join(import.meta.dirname, "../bunfig.toml");
const PAYLOAD = Buffer.from("CLI end-to-end verified bytes\n", "utf8");
const PAYLOAD_MD5 = createHash("md5").update(PAYLOAD).digest("hex");
const SECRET_KEY = "cli-process-secret-key";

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

function newFolder(prefix: string): string {
  const folder = testFolder(prefix);
  tempFolders.push(folder);
  return folder;
}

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

async function runCliProcess(options: {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly envOverrides?: Readonly<Record<string, string | undefined>>;
}) {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.WORLD_LIBRARY_BASE_URL;
  delete env.WORLD_LIBRARY_API_KEY;
  delete env.WORLD_LIBRARY_STATE_DIR;
  if (options.envOverrides !== undefined) {
    for (const [key, value] of Object.entries(options.envOverrides)) {
      if (value === undefined) {
        delete env[key];
      } else {
        env[key] = value;
      }
    }
  }

  const proc = Bun.spawn([process.execPath, "run", cli, ...options.argv], {
    cwd: options.cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 15_000,
    killSignal: "SIGKILL",
  });

  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  await proc.exited;

  return {
    signalCode: proc.signalCode,
    exitCode: proc.exitCode,
    stdout,
    stderr,
  };
}

function parseJson(text: string): unknown {
  return JSON.parse(text);
}

describe("the-world-library CLI process seam", () => {
  test("status reports that the command-line tool runs, from any folder", async () => {
    const elsewhere = newFolder("cli-status-");
    const ran = await runCliProcess({
      argv: ["status", "--json"],
      cwd: elsewhere,
    });

    expect({
      signalCode: ran.signalCode,
      exitCode: ran.exitCode,
      stderr: ran.stderr,
    }).toEqual({ signalCode: null, exitCode: 0, stderr: "" });

    expect(parseJson(ran.stdout)).toMatchObject({
      result: {
        commandIdentity: "the-world-library.status",
        causeCode: "SUCCESS_UNCHANGED",
        data: { ready: true },
      },
    });
  });

  test("resolve --json emits one pure envelope and redacts membership key", async () => {
    const server = startServer(() =>
      Response.json({
        download_url: "https://dl.example/item.pdf",
        account_fast_download_info: { downloads_left: 5 },
      }),
    );
    const cwd = newFolder("cli-resolve-");

    const ran = await runCliProcess({
      argv: ["resolve", PAYLOAD_MD5, "--json"],
      cwd,
      envOverrides: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });

    expect({
      signalCode: ran.signalCode,
      exitCode: ran.exitCode,
      stderr: ran.stderr,
    }).toEqual({ signalCode: null, exitCode: 0, stderr: "" });
    expect(ran.stdout).not.toContain(SECRET_KEY);
    expect(parseJson(ran.stdout)).toMatchObject({
      result: {
        commandIdentity: "the-world-library.resolve",
        causeCode: "SUCCESS_UNCHANGED",
        data: {
          md5: PAYLOAD_MD5,
          download_url: "https://dl.example/item.pdf",
          account_fast_download_info: { downloads_left: 5 },
        },
      },
    });
  });

  test("resolve refusal without --json exits 3 with empty stdout and redacted stderr", async () => {
    const server = startServer(() =>
      Response.json(
        { download_url: null, error: `Denied key=${SECRET_KEY}` },
        { status: 403 },
      ),
    );
    const cwd = newFolder("cli-refusal-");

    const ran = await runCliProcess({
      argv: ["resolve", PAYLOAD_MD5],
      cwd,
      envOverrides: {
        WORLD_LIBRARY_BASE_URL: server.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
    });

    expect(ran.signalCode).toBeNull();
    expect(ran.exitCode).toBe(3);
    expect(ran.stdout).toBe("");
    expect(ran.stderr).toContain("DOMAIN_LIBRARY_UPSTREAM_REFUSED");
    expect(ran.stderr).not.toContain(SECRET_KEY);
  });

  test("download writes verified bytes through the real process and exits cleanly", async () => {
    const downloadServer = startServer(
      () => new Response(PAYLOAD, { status: 200 }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/verified.bin`,
        account_fast_download_info: { downloads_left: 3 },
      }),
    );

    const cwd = newFolder("cli-download-");
    const stateDir = newFolder("cli-download-state-");
    const targetFile = join(cwd, "verified.bin");

    const ran = await runCliProcess({
      argv: ["download", PAYLOAD_MD5, "--out", targetFile, "--json"],
      cwd,
      envOverrides: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
        WORLD_LIBRARY_STATE_DIR: stateDir,
      },
    });

    expect({
      signalCode: ran.signalCode,
      exitCode: ran.exitCode,
      stderr: ran.stderr,
    }).toEqual({ signalCode: null, exitCode: 0, stderr: "" });
    expect(readFileSync(targetFile)).toEqual(PAYLOAD);
    expect(parseJson(ran.stdout)).toMatchObject({
      result: {
        commandIdentity: "the-world-library.download",
        causeCode: "SUCCESS_COMPLETED",
        data: { path: targetFile, bytes: PAYLOAD.byteLength },
      },
    });
  });

  test("autoloads .env from the working directory and refuses when absent", async () => {
    const server = startServer(() =>
      Response.json({
        download_url: "https://dl.example/from-dotenv.pdf",
        account_fast_download_info: null,
      }),
    );
    const cwd = newFolder("cli-dotenv-");
    writeFileSync(join(cwd, "bunfig.toml"), readFileSync(repoBunfig, "utf8"));

    const withoutDotEnv = await runCliProcess({
      argv: ["resolve", PAYLOAD_MD5, "--json"],
      cwd,
    });
    expect(withoutDotEnv.signalCode).toBeNull();
    expect(withoutDotEnv.exitCode).toBe(3);
    expect(parseJson(withoutDotEnv.stdout)).toMatchObject({
      result: { causeCode: "DOMAIN_LIBRARY_CONFIG_MISSING" },
    });

    writeFileSync(
      join(cwd, ".env"),
      `WORLD_LIBRARY_BASE_URL=${server.url.origin}\nWORLD_LIBRARY_API_KEY=${SECRET_KEY}\n`,
    );

    const withDotEnv = await runCliProcess({
      argv: ["resolve", PAYLOAD_MD5, "--json"],
      cwd,
    });
    expect(withDotEnv.signalCode).toBeNull();
    expect(withDotEnv.exitCode).toBe(0);
    expect(parseJson(withDotEnv.stdout)).toMatchObject({
      result: {
        causeCode: "SUCCESS_UNCHANGED",
        data: { download_url: "https://dl.example/from-dotenv.pdf" },
      },
    });
  });

  test("search refuses blank query with exit 3 and invalid --source with exit 2", async () => {
    const cwd = newFolder("cli-search-");

    const blank = await runCliProcess({
      argv: ["search", "   ", "--json"],
      cwd,
    });
    expect({
      signalCode: blank.signalCode,
      exitCode: blank.exitCode,
      stderr: blank.stderr,
    }).toEqual({ signalCode: null, exitCode: 3, stderr: "" });
    expect(parseJson(blank.stdout)).toMatchObject({
      result: {
        commandIdentity: "the-world-library.search",
        causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      },
    });

    const badSource = await runCliProcess({
      argv: ["search", "dune", "--source", "nope", "--json"],
      cwd,
    });
    expect({
      signalCode: badSource.signalCode,
      exitCode: badSource.exitCode,
      stderr: badSource.stderr,
    }).toEqual({ signalCode: null, exitCode: 2, stderr: "" });
    expect(parseJson(badSource.stdout)).toMatchObject({
      result: { causeCode: "USAGE_INVALID_INVOCATION" },
    });
  });
});
