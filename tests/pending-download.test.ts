import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";
import { testFolder } from "./support/test-folder.ts";

const PAYLOAD = Buffer.from("Pending state test payload bytes\n", "utf8");
const PAYLOAD_MD5 = createHash("md5").update(PAYLOAD).digest("hex");
const SECRET_KEY = "pending-secret-membership-key";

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

function createRunner(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stateRoot: string;
}) {
  const cli = createLibraryCli({
    env: options.env,
    stateRoot: options.stateRoot,
  });
  const execute = runInProcess(cli.contract, cli.setup);
  return async (argv: readonly string[]) => {
    const ran = await execute(argv);
    if (ran.kind !== "envelope") {
      throw new Error(`Expected envelope, got ${ran.kind}.`);
    }
    return ran.envelope.result;
  };
}

describe("pending download state and recovery", () => {
  test("unconfirmed commit records pending case, blocks only that destination, and allows other destinations", async () => {
    let activeFilename = "blocked-dir";
    const downloadServer = startServer(
      () =>
        new Response(PAYLOAD, {
          status: 200,
          headers: {
            "content-disposition": `attachment; filename="${activeFilename}"`,
          },
        }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/file`,
        account_fast_download_info: null,
      }),
    );

    const outDir = newFolder("unconfirmed-out-");
    const blockedPath = join(outDir, "blocked-dir");
    mkdirSync(blockedPath);
    writeFileSync(join(blockedPath, "keep"), "non-empty");
    const stateRoot = newFolder("unconfirmed-state-");

    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot,
    });

    expect(
      await run([
        "download",
        PAYLOAD_MD5,
        "--out",
        outDir,
        "--overwrite",
        "--json",
      ]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "failed",
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED",
      transactionState: "unknown",
    });

    expect(await run(["pending", "--json"])).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        unfinished: [
          {
            commandIdentity: "the-world-library.download",
            destination: blockedPath,
            effects: ["library-file.write"],
          },
        ],
      },
    });

    expect(
      await run([
        "download",
        PAYLOAD_MD5,
        "--out",
        outDir,
        "--overwrite",
        "--json",
      ]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED",
    });

    activeFilename = "other-file.bin";
    expect(
      await run(["download", PAYLOAD_MD5, "--out", outDir, "--json"]),
    ).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_COMPLETED",
      data: { path: join(outDir, "other-file.bin") },
    });
    expect(readFileSync(join(outDir, "other-file.bin"))).toEqual(PAYLOAD);
  });

  test("refuses unreadable state folder on pending and download", async () => {
    const stateHost = newFolder("bad-state-");
    const badStatePath = join(stateHost, "not-a-dir");
    writeFileSync(badStatePath, "blocking-file");

    const downloadServer = startServer(
      () => new Response(PAYLOAD, { status: 200 }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/file`,
        account_fast_download_info: null,
      }),
    );

    const outDir = newFolder("bad-state-out-");
    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: badStatePath,
    });

    expect(await run(["pending", "--json"])).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_STATE_UNAVAILABLE",
    });

    expect(
      await run([
        "download",
        PAYLOAD_MD5,
        "--out",
        join(outDir, "file.bin"),
        "--json",
      ]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE",
    });
  });
});
