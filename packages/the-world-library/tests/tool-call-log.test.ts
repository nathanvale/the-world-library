import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runMcpRequest } from "../src/mcp-server.ts";
import { testFolder } from "./support/test-folder.ts";

const PAYLOAD = Buffer.from("Logged library file bytes\n", "utf8");
const PAYLOAD_MD5 = createHash("md5").update(PAYLOAD).digest("hex");
const PLANTED_BEARER_KEY = "planted-bearer-key-7f3a";
const PLANTED_MEMBERSHIP_KEY = "planted-membership-key-91c2";
const PLANTED_QUERY = "planted-query-secret-5d0e";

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

function callTool(
  origin: string,
  name: string,
  args: Record<string, unknown>,
): Promise<Response> {
  return fetch(`${origin}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${PLANTED_BEARER_KEY}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
}

function parseLines(lines: readonly string[]): unknown[] {
  return lines.map((line): unknown => JSON.parse(line));
}

function readField(entry: unknown, key: string): unknown {
  return Reflect.get(Object(entry), key);
}

describe("Tool Call Log", () => {
  test("writes a start and finish line per call with tool, duration, outcome and cause code, and never a planted secret", async () => {
    const downloadServer = startServer(
      () =>
        new Response(PAYLOAD, {
          status: 200,
          headers: { "content-disposition": 'attachment; filename="a.pdf"' },
        }),
    );
    const libraryHost = startServer(() =>
      Response.json({
        download_url: `${downloadServer.url.origin}/files/a.pdf?token=${PLANTED_MEMBERSHIP_KEY}`,
        account_fast_download_info: { downloads_left: 9 },
      }),
    );
    const indexServer = startServer(() =>
      Response.json({ took: 1, hits: { total: { value: 0 }, hits: [] } }),
    );
    const lines: string[] = [];
    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: {
          WORLD_LIBRARY_MCP_KEY: PLANTED_BEARER_KEY,
          WORLD_LIBRARY_BASE_URL: libraryHost.url.origin,
          WORLD_LIBRARY_API_KEY: PLANTED_MEMBERSHIP_KEY,
          WORLD_LIBRARY_DOWNLOAD_DIR: realpathSync(newFolder("call-log-out-")),
        },
        indexOrigin: indexServer.url.origin,
        stateRoot: join(newFolder("call-log-state-"), "state"),
        writeCallLog: (line) => lines.push(line),
      }),
    );

    const downloaded = await callTool(
      mcpServer.url.origin,
      "download_library_file",
      { md5: PAYLOAD_MD5, out: "a.pdf" },
    );
    const downloadText = await downloaded.text();
    expect(downloadText).toContain("sig=");
    await (
      await callTool(mcpServer.url.origin, "search_catalog", {
        query: PLANTED_QUERY,
      })
    ).text();
    await (
      await callTool(mcpServer.url.origin, "download_library_file", {
        md5: PAYLOAD_MD5,
        out: "../escape.pdf",
      })
    ).text();

    const entries = parseLines(lines);
    expect(entries).toMatchObject([
      { event: "tool_call_started", tool: "download_library_file" },
      {
        event: "tool_call_finished",
        tool: "download_library_file",
        outcome: "ok",
        cause_code: null,
      },
      { event: "tool_call_started", tool: "search_catalog" },
      { event: "tool_call_finished", tool: "search_catalog", outcome: "ok" },
      { event: "tool_call_started", tool: "download_library_file" },
      {
        event: "tool_call_finished",
        tool: "download_library_file",
        outcome: "error",
        cause_code: "DOMAIN_LIBRARY_INVALID_INPUT",
      },
    ]);
    expect(readField(entries[1], "call")).toBe(readField(entries[0], "call"));
    expect(typeof readField(entries[1], "duration_ms")).toBe("number");
    expect(typeof readField(entries[5], "duration_ms")).toBe("number");

    const logText = lines.join("\n");
    for (const planted of [
      PLANTED_BEARER_KEY,
      PLANTED_MEMBERSHIP_KEY,
      PLANTED_QUERY,
      "sig=",
      "exp=",
      "http",
    ]) {
      expect(logText).not.toContain(planted);
    }
  });

  test("shows a hung call by its start line before it finishes", async () => {
    let releaseIndex: () => void = () => {};
    const indexHeld = new Promise<void>((resolve) => {
      releaseIndex = resolve;
    });
    let indexReached: () => void = () => {};
    const indexCalled = new Promise<void>((resolve) => {
      indexReached = resolve;
    });
    const indexServer = startServer(async () => {
      indexReached();
      await indexHeld;
      return Response.json({
        took: 1,
        hits: { total: { value: 0 }, hits: [] },
      });
    });
    const lines: string[] = [];
    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: {},
        indexOrigin: indexServer.url.origin,
        writeCallLog: (line) => lines.push(line),
      }),
    );

    const pending = callTool(mcpServer.url.origin, "search_catalog", {
      query: "slow",
    });
    await indexCalled;
    expect(parseLines(lines)).toMatchObject([
      { event: "tool_call_started", tool: "search_catalog" },
    ]);

    releaseIndex();
    await (await pending).text();
    expect(parseLines(lines)).toMatchObject([
      { event: "tool_call_started", tool: "search_catalog" },
      { event: "tool_call_finished", tool: "search_catalog", outcome: "ok" },
    ]);
  });
});
