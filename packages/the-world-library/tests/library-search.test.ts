import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";
import { testFolder } from "./support/test-folder.ts";

const BOOK_BYTES = Buffer.from(
  "Frankenstein; or, The Modern Prometheus — public domain fixture bytes\n",
  "utf8",
);
const BOOK_MD5 = createHash("md5").update(BOOK_BYTES).digest("hex");
const SECRET_KEY = "e2e-pipeline-secret-key";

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
  handler: (request: Request) => Response | Promise<Response>,
) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: handler,
  });
  activeServers.push(server);
  return server;
}

function newFolder(prefix: string): string {
  const folder = testFolder(prefix);
  tempFolders.push(folder);
  return folder;
}

function readFirstMd5(data: unknown): string {
  if (typeof data !== "object" || data === null) {
    throw new Error("Expected object data from search.");
  }
  const results: unknown = Object.hasOwn(data, "results")
    ? Reflect.get(data, "results")
    : undefined;
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error("Expected at least one search result.");
  }
  const first: unknown = results[0];
  if (typeof first !== "object" || first === null) {
    throw new Error("Expected first search result object.");
  }
  const md5: unknown = Object.hasOwn(first, "md5")
    ? Reflect.get(first, "md5")
    : undefined;
  if (typeof md5 !== "string") {
    throw new Error("Expected string md5 on catalog record.");
  }
  return md5;
}

describe("end-to-end search -> resolve -> download -> pending pipeline", () => {
  test("chains search output MD5 into resolve and verified atomic download without leaking membership key", async () => {
    const nonAuthRequests: string[] = [];
    const libraryHostRequests: URL[] = [];

    const indexServer = startServer((request) => {
      nonAuthRequests.push(request.url);
      return Response.json({
        took: 3,
        hits: {
          total: { value: 1, relation: "eq" },
          hits: [
            {
              _id: `md5:${BOOK_MD5}`,
              _score: 10.2,
              _source: {
                id: `md5:${BOOK_MD5}`,
                file_unified_data: {
                  title_best: "Frankenstein",
                  author_best: "Mary Shelley",
                  year_best: "1818",
                  extension_best: "epub",
                  filesize_best: BOOK_BYTES.byteLength,
                  identifiers_unified: { md5: [BOOK_MD5] },
                },
              },
            },
          ],
        },
      });
    });

    const downloadServer = startServer((request) => {
      nonAuthRequests.push(request.url);
      return new Response(BOOK_BYTES, {
        status: 200,
        headers: {
          "content-disposition": 'attachment; filename="frankenstein.epub"',
        },
      });
    });

    const libraryHost = startServer((request) => {
      const url = new URL(request.url);
      libraryHostRequests.push(url);
      if (url.searchParams.get("md5") !== BOOK_MD5) {
        return Response.json(
          { download_url: null, error: "Invalid md5" },
          { status: 404 },
        );
      }
      return Response.json({
        download_url: `${downloadServer.url.origin}/files/frankenstein.epub`,
        account_fast_download_info: { downloads_left: 19 },
      });
    });

    const outDir = newFolder("e2e-out-");
    const stateRoot = newFolder("e2e-state-");
    const cli = createLibraryCli({
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
      },
      stateRoot,
      indexOrigin: indexServer.url.origin,
    });
    const run = async (argv: readonly string[]) => {
      const ran = await runInProcess(cli.contract, cli.setup)(argv);
      if (ran.kind !== "envelope") {
        throw new Error(`Expected envelope, got ${ran.kind}.`);
      }
      return ran.envelope.result;
    };

    const searched = await run([
      "search",
      "mary shelley frankenstein",
      "--extension",
      "epub",
      "--json",
    ]);
    expect(searched.exitCode).toBe(0);
    const discoveredMd5 = readFirstMd5(searched.data);
    expect(discoveredMd5).toBe(BOOK_MD5);

    const resolved = await run(["resolve", discoveredMd5, "--json"]);
    expect(resolved).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        md5: BOOK_MD5,
        download_url: `${downloadServer.url.origin}/files/frankenstein.epub`,
        account_fast_download_info: { downloads_left: 19 },
      },
    });

    const downloaded = await run([
      "download",
      discoveredMd5,
      "--out",
      outDir,
      "--json",
    ]);
    const savedPath = join(outDir, "frankenstein.epub");
    expect(downloaded).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_COMPLETED",
      transactionState: "completed",
      data: {
        md5: BOOK_MD5,
        path: savedPath,
        bytes: BOOK_BYTES.byteLength,
      },
    });

    expect(readFileSync(savedPath)).toEqual(BOOK_BYTES);
    expect(readdirSync(outDir)).toEqual(["frankenstein.epub"]);

    expect(libraryHostRequests).toHaveLength(2);
    for (const req of libraryHostRequests) {
      expect(req.searchParams.get("key")).toBe(SECRET_KEY);
    }
    expect(nonAuthRequests.length).toBeGreaterThanOrEqual(2);
    for (const url of nonAuthRequests) {
      expect(url).not.toContain(SECRET_KEY);
    }

    expect(await run(["pending", "--json"])).toMatchObject({
      exitCode: 0,
      data: { unfinished: [] },
    });
  });
});
