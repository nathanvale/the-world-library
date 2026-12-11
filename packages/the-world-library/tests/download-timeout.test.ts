import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";
import { parseMilliseconds } from "../src/fast-download.ts";
import { testFolder } from "./support/test-folder.ts";

const PAYLOAD = Buffer.from("Bytes that arrive on the second try\n", "utf8");
const PAYLOAD_MD5 = createHash("md5").update(PAYLOAD).digest("hex");
const SECRET_KEY = "retry-secret-membership-key";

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

function startLibraryHost(
  answer: (request: Request, count: number) => Response | Promise<Response>,
) {
  const requests = { count: 0 };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => {
      requests.count += 1;
      return answer(request, requests.count);
    },
  });
  activeServers.push(server);
  return { origin: server.url.origin, requests };
}

function startDownloadServerThatCutsFirstConnection() {
  const connections = { count: 0 };
  const server = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data(socket) {
        connections.count += 1;
        socket.write(
          `HTTP/1.1 200 OK\r\ncontent-length: ${String(PAYLOAD.byteLength)}\r\nconnection: close\r\n\r\n`,
        );
        if (connections.count === 1) {
          socket.write(PAYLOAD.subarray(0, PAYLOAD.byteLength / 2));
          socket.terminate();
          return;
        }
        socket.end(PAYLOAD);
      },
    },
  });
  activeServers.push(server);
  return { origin: `http://127.0.0.1:${String(server.port)}`, connections };
}

function stalled(request: Request): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    request.signal.addEventListener("abort", () => {
      reject(new Error("aborted"));
    });
  });
}

async function download(options: {
  readonly libraryOrigin: string;
  readonly out: string;
  readonly apiTimeoutMs?: number;
}) {
  const apiTimeout =
    options.apiTimeoutMs === undefined
      ? undefined
      : parseMilliseconds(options.apiTimeoutMs);
  if (apiTimeout !== undefined && !apiTimeout.ok) {
    throw new Error(apiTimeout.message);
  }
  const cli = createLibraryCli({
    env: {
      WORLD_LIBRARY_BASE_URL: options.libraryOrigin,
      WORLD_LIBRARY_API_KEY: SECRET_KEY,
    },
    stateRoot: newFolder("retry-state-"),
    apiTimeoutMs: apiTimeout?.value,
  });
  const ran = await runInProcess(
    cli.contract,
    cli.setup,
  )(["download", PAYLOAD_MD5, "--out", options.out, "--json"]);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected envelope, got ${ran.kind}.`);
  }
  return ran.envelope.result;
}

describe("download tries once more after a dropped connection or a missed time budget", () => {
  test("the download server cuts the first connection, the second delivers verified bytes", async () => {
    const downloadServer = startDownloadServerThatCutsFirstConnection();
    const libraryHost = startLibraryHost(() =>
      Response.json({
        download_url: `${downloadServer.origin}/retry.bin`,
        account_fast_download_info: null,
      }),
    );
    const outDir = newFolder("retry-out-");
    const out = join(outDir, "retry.bin");

    expect(
      await download({ libraryOrigin: libraryHost.origin, out }),
    ).toMatchObject({
      exitCode: 0,
      outcome: "success",
      causeCode: "SUCCESS_COMPLETED",
      data: { md5: PAYLOAD_MD5, path: out, bytes: PAYLOAD.byteLength },
    });
    expect(readFileSync(out)).toEqual(PAYLOAD);
    expect(readdirSync(outDir)).toEqual(["retry.bin"]);
    expect(downloadServer.connections.count).toBe(2);
    expect(libraryHost.requests.count).toBe(1);
  });

  test("the library host misses its time budget once, the second request resolves and downloads", async () => {
    const downloadServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => new Response(PAYLOAD, { status: 200 }),
    });
    activeServers.push(downloadServer);
    const libraryHost = startLibraryHost((request, count) =>
      count === 1
        ? stalled(request)
        : Response.json({
            download_url: `${downloadServer.url.origin}/late.bin`,
            account_fast_download_info: null,
          }),
    );
    const outDir = newFolder("retry-late-out-");
    const out = join(outDir, "late.bin");

    expect(
      await download({
        libraryOrigin: libraryHost.origin,
        out,
        apiTimeoutMs: 50,
      }),
    ).toMatchObject({
      exitCode: 0,
      outcome: "success",
      causeCode: "SUCCESS_COMPLETED",
      data: { md5: PAYLOAD_MD5, path: out, bytes: PAYLOAD.byteLength },
    });
    expect(readFileSync(out)).toEqual(PAYLOAD);
    expect(libraryHost.requests.count).toBe(2);
  });
});
