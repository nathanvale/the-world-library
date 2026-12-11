import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";
import { parseMilliseconds, parseRecordDigest } from "../src/fast-download.ts";
import {
  inspectDestinationPath,
  resolveDestinationFileName,
} from "../src/library-file.ts";
import { testFolder } from "./support/test-folder.ts";

const PAYLOAD = Buffer.from("The World Library sample payload bytes\n", "utf8");
const PAYLOAD_MD5 = createHash("md5").update(PAYLOAD).digest("hex");
const SECRET_KEY = "download-secret-membership-key";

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
  readonly downloadTimeoutMs?: number;
}) {
  const downloadTimeout =
    options.downloadTimeoutMs === undefined
      ? undefined
      : parseMilliseconds(options.downloadTimeoutMs);
  if (downloadTimeout !== undefined && !downloadTimeout.ok) {
    throw new Error(downloadTimeout.message);
  }
  const cli = createLibraryCli({
    env: options.env,
    stateRoot: options.stateRoot,
    downloadTimeoutMs: downloadTimeout?.value,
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

describe("library-file path and filename helpers", () => {
  test("resolveDestinationFileName applies precedence and strips traversal", () => {
    const digest = parseRecordDigest(PAYLOAD_MD5);
    expect(digest.ok).toBe(true);
    if (!digest.ok) return;

    expect(
      resolveDestinationFileName({
        contentDisposition: "attachment; filename*=UTF-8''my%20book.pdf",
        downloadUrl: "https://dl.example/fallback.bin",
        expectedDigest: digest.value,
      }),
    ).toBe("my book.pdf");

    expect(
      resolveDestinationFileName({
        contentDisposition: 'attachment; filename="../../escape.epub"',
        downloadUrl: "https://dl.example/fallback.bin",
        expectedDigest: digest.value,
      }),
    ).toBe("escape.epub");

    expect(
      resolveDestinationFileName({
        contentDisposition: null,
        downloadUrl: "https://dl.example/files/chapter-1.pdf?sig=abc",
        expectedDigest: digest.value,
      }),
    ).toBe("chapter-1.pdf");

    expect(
      resolveDestinationFileName({
        contentDisposition: 'attachment; filename=".."',
        downloadUrl: "https://dl.example/",
        expectedDigest: digest.value,
      }),
    ).toBe(PAYLOAD_MD5);
  });

  test("inspectDestinationPath classifies new file, existing file, directory, and missing parent", async () => {
    const root = newFolder("inspect-dest-");
    const existingFile = join(root, "present.bin");
    writeFileSync(existingFile, "data");

    expect(await inspectDestinationPath(join(root, "fresh.bin"))).toEqual({
      kind: "new-file",
      path: join(root, "fresh.bin"),
    });
    expect(await inspectDestinationPath(existingFile)).toEqual({
      kind: "existing-file",
      path: existingFile,
    });
    expect(await inspectDestinationPath(root)).toEqual({
      kind: "directory",
      path: root,
    });
    expect(
      (await inspectDestinationPath(join(root, "missing-dir", "file.bin")))
        .kind,
    ).toBe("invalid");
    expect((await inspectDestinationPath("   ")).kind).toBe("invalid");
  });
});

describe("download command through agent-cli-kernel", () => {
  test("downloads verified bytes, isolates membership key from download server, and leaves no temp files", async () => {
    const seenLibraryRequests: URL[] = [];
    const seenDownloadRequests: Array<{
      readonly url: URL;
      readonly rawHeaders: string;
    }> = [];

    const downloadServer = startServer((request) => {
      seenDownloadRequests.push({
        url: new URL(request.url),
        rawHeaders: JSON.stringify(
          Object.fromEntries(request.headers.entries()),
        ),
      });
      return new Response(PAYLOAD, { status: 200 });
    });

    const libraryHost = startServer((request) => {
      seenLibraryRequests.push(new URL(request.url));
      return Response.json({
        download_url: `${downloadServer.url.origin}/files/sample.bin`,
        account_fast_download_info: { downloads_left: 9 },
      });
    });

    const outDir = newFolder("download-out-");
    const stateRoot = newFolder("download-state-");
    const targetFile = join(outDir, "book.bin");
    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot,
    });

    const result = await run([
      "download",
      PAYLOAD_MD5,
      "--out",
      targetFile,
      "--json",
    ]);

    expect(result).toMatchObject({
      exitCode: 0,
      outcome: "success",
      causeCode: "SUCCESS_COMPLETED",
      transactionState: "completed",
      effects: { completed: ["library-file.write"] },
      data: {
        md5: PAYLOAD_MD5,
        path: targetFile,
        bytes: PAYLOAD.byteLength,
        download_url: `${downloadServer.url.origin}/files/sample.bin`,
        account_fast_download_info: { downloads_left: 9 },
      },
    });

    expect(readFileSync(targetFile)).toEqual(PAYLOAD);
    expect(readdirSync(outDir)).toEqual(["book.bin"]);

    expect(seenLibraryRequests).toHaveLength(1);
    expect(seenLibraryRequests[0]?.searchParams.get("key")).toBe(SECRET_KEY);

    expect(seenDownloadRequests).toHaveLength(1);
    expect(seenDownloadRequests[0]?.url.toString()).not.toContain(SECRET_KEY);
    expect(seenDownloadRequests[0]?.rawHeaders).not.toContain(SECRET_KEY);

    expect(await run(["pending", "--json"])).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_UNCHANGED",
      data: { unfinished: [] },
    });
  });

  test("derives filename inside existing directory and follows download server redirect", async () => {
    const downloadServer = startServer((request) => {
      const url = new URL(request.url);
      if (url.pathname === "/start") {
        return new Response(null, {
          status: 302,
          headers: { location: `${url.origin}/final/ignored.bin` },
        });
      }
      return new Response(PAYLOAD, {
        status: 200,
        headers: {
          "content-disposition": 'attachment; filename="chosen-book.pdf"',
        },
      });
    });

    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/start`,
        account_fast_download_info: null,
      }),
    );

    const outDir = newFolder("download-dir-");
    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: newFolder("download-dir-state-"),
    });

    const result = await run([
      "download",
      PAYLOAD_MD5,
      "--out",
      outDir,
      "--json",
    ]);
    const expectedPath = join(outDir, "chosen-book.pdf");

    expect(result).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_COMPLETED",
      data: { path: expectedPath, bytes: PAYLOAD.byteLength },
    });
    expect(readFileSync(expectedPath)).toEqual(PAYLOAD);
    expect(readdirSync(outDir)).toEqual(["chosen-book.pdf"]);
  });

  test("refuses to overwrite existing file without --overwrite and succeeds with --overwrite", async () => {
    let libraryHits = 0;
    const downloadServer = startServer(
      () => new Response(PAYLOAD, { status: 200 }),
    );
    const libraryHost = startServer(() => {
      libraryHits += 1;
      return Response.json({
        download_url: `${downloadServer.url.origin}/file.bin`,
        account_fast_download_info: null,
      });
    });

    const outDir = newFolder("overwrite-out-");
    const targetFile = join(outDir, "existing.bin");
    writeFileSync(targetFile, "original-content");

    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: newFolder("overwrite-state-"),
    });

    const refused = await run([
      "download",
      PAYLOAD_MD5,
      "--out",
      targetFile,
      "--json",
    ]);
    expect(refused).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_DESTINATION_EXISTS",
      data: null,
    });
    expect(libraryHits).toBe(0);
    expect(readFileSync(targetFile, "utf8")).toBe("original-content");

    const overwritten = await run([
      "download",
      PAYLOAD_MD5,
      "--out",
      targetFile,
      "--overwrite",
      "--json",
    ]);
    expect(overwritten).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_COMPLETED",
    });
    expect(libraryHits).toBe(1);
    expect(readFileSync(targetFile)).toEqual(PAYLOAD);
    expect(readdirSync(outDir)).toEqual(["existing.bin"]);
  });

  test("refuses overwriting an existing derived file inside --out directory without --overwrite", async () => {
    const downloadServer = startServer(
      () =>
        new Response(PAYLOAD, {
          status: 200,
          headers: {
            "content-disposition": 'attachment; filename="taken.pdf"',
          },
        }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/file`,
        account_fast_download_info: null,
      }),
    );
    const outDir = newFolder("dir-overwrite-");
    const existing = join(outDir, "taken.pdf");
    writeFileSync(existing, "keep-me");

    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: newFolder("dir-overwrite-state-"),
    });

    expect(
      await run(["download", PAYLOAD_MD5, "--out", outDir, "--json"]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_DESTINATION_EXISTS",
    });
    expect(readFileSync(existing, "utf8")).toBe("keep-me");
  });

  test("refuses digest mismatch, deletes temp file, and leaves destination absent", async () => {
    const downloadServer = startServer(
      () => new Response("corrupted-bytes", { status: 200 }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/corrupt.bin`,
        account_fast_download_info: null,
      }),
    );
    const outDir = newFolder("mismatch-out-");
    const targetFile = join(outDir, "corrupt.bin");

    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: newFolder("mismatch-state-"),
    });

    expect(
      await run(["download", PAYLOAD_MD5, "--out", targetFile, "--json"]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_DIGEST_MISMATCH",
      data: null,
    });
    expect(existsSync(targetFile)).toBe(false);
    expect(readdirSync(outDir)).toEqual([]);
  });

  test("maps download server 404 to DOMAIN_LIBRARY_UPSTREAM_REFUSED and writes nothing", async () => {
    const downloadServer = startServer(
      () => new Response("missing", { status: 404 }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/missing.bin`,
        account_fast_download_info: null,
      }),
    );
    const outDir = newFolder("dl-404-out-");
    const targetFile = join(outDir, "missing.bin");

    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: newFolder("dl-404-state-"),
    });

    expect(
      await run(["download", PAYLOAD_MD5, "--out", targetFile, "--json"]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
    });
    expect(readdirSync(outDir)).toEqual([]);
  });

  test("maps a download server that stalls twice to DOMAIN_LIBRARY_NETWORK_FAILED after one retry", async () => {
    const downloadRequests = { count: 0 };
    const downloadServer = startServer(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          downloadRequests.count += 1;
          request.signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/slow.bin`,
        account_fast_download_info: null,
      }),
    );
    const outDir = newFolder("dl-timeout-out-");
    const targetFile = join(outDir, "slow.bin");

    const run = createRunner({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot: newFolder("dl-timeout-state-"),
      downloadTimeoutMs: 50,
    });

    expect(
      await run(["download", PAYLOAD_MD5, "--out", targetFile, "--json"]),
    ).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
    });
    expect(readdirSync(outDir)).toEqual([]);
    expect(downloadRequests.count).toBe(2);
  });
});
