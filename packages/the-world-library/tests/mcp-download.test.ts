import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { runMcpRequest } from "../src/mcp-server.ts";
import { testFolder } from "./support/test-folder.ts";

const PAYLOAD = Buffer.from("MCP downloaded library file bytes\n", "utf8");
const PAYLOAD_MD5 = createHash("md5").update(PAYLOAD).digest("hex");
const SECRET_KEY = "mcp-secret-membership-key";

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

async function callMcp(
  origin: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  const response = await fetch(`${origin}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response.json();
}

describe("MCP download and pending tools", () => {
  test("resolves, downloads inside WORLD_LIBRARY_DOWNLOAD_DIR, emits resource_link, and reports pending downloads", async () => {
    let activeFilename = "sample-book.pdf";
    const downloadServer = startServer(
      () =>
        new Response(PAYLOAD, {
          status: 200,
          headers: {
            "content-disposition": `attachment; filename="${activeFilename}"`,
          },
        }),
    );
    let fastDownloadCalls = 0;
    const libraryHost = startServer((request) => {
      fastDownloadCalls += 1;
      const url = new URL(request.url);
      expect(url.pathname).toBe("/dyn/api/fast_download.json");
      expect(url.searchParams.get("md5")).toBe(PAYLOAD_MD5);
      expect(url.searchParams.get("key")).toBe(SECRET_KEY);
      return Response.json({
        download_url: `${downloadServer.url.origin}/files/${activeFilename}`,
        account_fast_download_info: { downloads_left: 24 },
      });
    });

    const outDir = realpathSync(newFolder("mcp-download-out-"));
    const stateRoot = join(newFolder("mcp-download-state-"), "state");
    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: {
          WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
          WORLD_LIBRARY_API_KEY: SECRET_KEY,
          WORLD_LIBRARY_DOWNLOAD_DIR: outDir,
        },
        stateRoot,
      }),
    );

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "list_pending_downloads", arguments: {} },
      }),
    ).toMatchObject({
      id: 10,
      result: { isError: false, structuredContent: { unfinished: [] } },
    });

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "resolve_fast_download",
          arguments: { md5: PAYLOAD_MD5, path_index: 0, domain_index: 1 },
        },
      }),
    ).toMatchObject({
      id: 11,
      result: {
        isError: false,
        structuredContent: {
          md5: PAYLOAD_MD5,
          download_url: `${downloadServer.url.origin}/files/sample-book.pdf`,
          account_fast_download_info: { downloads_left: 24 },
        },
      },
    });

    const targetPath = join(outDir, "book.pdf");
    const expectedFileUrl = `${mcpServer.url.origin}/files/book.pdf`;
    const downloaded = await callMcp(mcpServer.url.origin, {
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "download_library_file",
        arguments: { md5: PAYLOAD_MD5, out: "book.pdf" },
      },
    });
    expect(downloaded).toMatchObject({
      id: 12,
      result: {
        isError: false,
        content: [
          { type: "text" },
          {
            type: "resource_link",
            uri: expectedFileUrl,
            name: "book.pdf",
            mimeType: "application/pdf",
          },
        ],
        structuredContent: {
          md5: PAYLOAD_MD5,
          path: targetPath,
          bytes: PAYLOAD.byteLength,
          file_url: expectedFileUrl,
        },
      },
    });
    expect(readFileSync(targetPath)).toEqual(PAYLOAD);
    const fetched = await fetch(expectedFileUrl);
    expect(fetched.status).toBe(200);
    expect(Buffer.from(await fetched.arrayBuffer())).toEqual(PAYLOAD);

    const callsBeforeRepeat = fastDownloadCalls;
    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "book.pdf" },
        },
      }),
    ).toMatchObject({
      id: 13,
      result: {
        isError: false,
        structuredContent: {
          md5: PAYLOAD_MD5,
          path: targetPath,
          bytes: PAYLOAD.byteLength,
          already_saved: true,
          file_url: expectedFileUrl,
        },
      },
    });
    expect(fastDownloadCalls).toBe(callsBeforeRepeat);

    const otherPath = join(outDir, "other.pdf");
    writeFileSync(otherPath, "different bytes\n");
    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 131,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "other.pdf" },
        },
      }),
    ).toMatchObject({
      id: 131,
      result: {
        isError: true,
        structuredContent: {
          kind: "failed",
          cause_code: "DOMAIN_LIBRARY_DESTINATION_EXISTS",
          retryable: false,
        },
      },
    });
    expect(fastDownloadCalls).toBe(callsBeforeRepeat);
    expect(readFileSync(otherPath, "utf8")).toBe("different bytes\n");

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "book.pdf", overwrite: true },
        },
      }),
    ).toMatchObject({
      id: 14,
      result: {
        isError: false,
        structuredContent: {
          md5: PAYLOAD_MD5,
          path: targetPath,
          bytes: PAYLOAD.byteLength,
        },
      },
    });

    activeFilename = "blocked-dir";
    const blockedPath = join(outDir, "blocked-dir");
    mkdirSync(blockedPath);
    writeFileSync(join(blockedPath, "keep"), "non-empty");

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 15,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: ".", overwrite: true },
        },
      }),
    ).toMatchObject({
      id: 15,
      result: {
        isError: true,
        structuredContent: {
          kind: "failed",
          cause_code: "DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED",
          retryable: false,
        },
      },
    });

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 16,
        method: "tools/call",
        params: { name: "list_pending_downloads", arguments: {} },
      }),
    ).toMatchObject({
      id: 16,
      result: {
        isError: false,
        structuredContent: {
          unfinished: [
            {
              commandIdentity: "the-world-library.download",
              destination: blockedPath,
              effects: ["library-file.write"],
            },
          ],
        },
      },
    });
  });

  test("creates missing subfolders inside WORLD_LIBRARY_DOWNLOAD_DIR but never through a symlink or a file", async () => {
    const downloadServer = startServer(() => new Response(PAYLOAD));
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/files/x.pdf`,
        account_fast_download_info: { downloads_left: 3 },
      }),
    );
    const outDir = realpathSync(newFolder("mcp-subfolder-out-"));
    const outsideDir = realpathSync(newFolder("mcp-subfolder-outside-"));
    symlinkSync(outsideDir, join(outDir, "escape-link"));
    writeFileSync(join(outDir, "plain-file"), "not a folder");
    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: {
          WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
          WORLD_LIBRARY_API_KEY: SECRET_KEY,
          WORLD_LIBRARY_DOWNLOAD_DIR: outDir,
        },
        stateRoot: join(newFolder("mcp-subfolder-state-"), "state"),
      }),
    );
    const download = (out: string) =>
      callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 30,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out },
        },
      });

    const targetPath = join(outDir, "melanie", "novels", "book.pdf");
    expect(await download("melanie/novels/book.pdf")).toMatchObject({
      result: {
        isError: false,
        structuredContent: { path: targetPath, bytes: PAYLOAD.byteLength },
      },
    });
    expect(readFileSync(targetPath)).toEqual(PAYLOAD);

    expect(await download("escape-link/new/sneaky.pdf")).toMatchObject({
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_INVALID_INPUT" },
      },
    });
    expect(existsSync(join(outsideDir, "new"))).toBe(false);

    expect(await download("plain-file/book.pdf")).toMatchObject({
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_INVALID_INPUT" },
      },
    });
  });

  test("refuses base_url overrides, missing WORLD_LIBRARY_DOWNLOAD_DIR, traversal, and symlink escapes", async () => {
    const downloadRoot = realpathSync(newFolder("mcp-confined-root-"));
    const outsideDir = realpathSync(newFolder("mcp-outside-"));
    symlinkSync(outsideDir, join(downloadRoot, "escape-link"));

    const unconfinedServer = startServer((request) =>
      runMcpRequest(request, { env: {} }),
    );
    expect(
      await callMcp(unconfinedServer.url.origin, {
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "book.pdf" },
        },
      }),
    ).toMatchObject({
      id: 20,
      result: {
        isError: true,
        structuredContent: {
          cause_code: "DOMAIN_LIBRARY_CONFIG_MISSING",
          retryable: false,
        },
      },
    });

    const confinedServer = startServer((request) =>
      runMcpRequest(request, {
        env: { WORLD_LIBRARY_DOWNLOAD_DIR: downloadRoot },
      }),
    );

    expect(
      await callMcp(confinedServer.url.origin, {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: {
          name: "resolve_fast_download",
          arguments: {
            md5: PAYLOAD_MD5,
            base_url: "https://attacker.example",
          },
        },
      }),
    ).toMatchObject({
      id: 21,
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_INVALID_INPUT" },
      },
    });

    expect(
      await callMcp(confinedServer.url.origin, {
        jsonrpc: "2.0",
        id: 22,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "../outside.pdf" },
        },
      }),
    ).toMatchObject({
      id: 22,
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_INVALID_INPUT" },
      },
    });

    expect(
      await callMcp(confinedServer.url.origin, {
        jsonrpc: "2.0",
        id: 23,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: {
            md5: PAYLOAD_MD5,
            out: join(outsideDir, "abs.pdf"),
          },
        },
      }),
    ).toMatchObject({
      id: 23,
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_INVALID_INPUT" },
      },
    });

    expect(
      await callMcp(confinedServer.url.origin, {
        jsonrpc: "2.0",
        id: 24,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "escape-link/sneaky.pdf" },
        },
      }),
    ).toMatchObject({
      id: 24,
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_INVALID_INPUT" },
      },
    });
  });

  test("sends no second download request after the MCP client cancels", async () => {
    const cancel = new AbortController();
    const downloadRequests = { count: 0 };
    const downloadServer = startServer(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          downloadRequests.count += 1;
          cancel.abort();
          request.signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/files/cancelled.pdf`,
        account_fast_download_info: null,
      }),
    );
    const outDir = realpathSync(newFolder("mcp-cancel-out-"));
    const request = new Request("http://127.0.0.1/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 70,
        method: "tools/call",
        params: {
          name: "download_library_file",
          arguments: { md5: PAYLOAD_MD5, out: "cancelled.pdf" },
        },
      }),
      signal: cancel.signal,
    });

    const response = await runMcpRequest(request, {
      env: {
        WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
        WORLD_LIBRARY_DOWNLOAD_DIR: outDir,
      },
      stateRoot: join(newFolder("mcp-cancel-state-"), "state"),
    });

    expect(await response.json()).toMatchObject({
      id: 70,
      result: {
        isError: true,
        structuredContent: { cause_code: "DOMAIN_LIBRARY_NETWORK_FAILED" },
      },
    });
    expect(downloadRequests.count).toBe(1);
    expect(existsSync(join(outDir, "cancelled.pdf"))).toBe(false);
  });
});
