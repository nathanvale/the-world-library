import { afterEach, describe, expect, test } from "bun:test";
import { runMcpRequest, runMcpServer } from "../src/mcp-server.ts";

const activeServers: Array<{ stop(closeActiveConnections?: boolean): void }> =
  [];

afterEach(() => {
  while (activeServers.length > 0) {
    activeServers.pop()?.stop(true);
  }
});

const sampleHit = {
  _index: "aarecords__5",
  _id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
  _score: 12.5,
  _source: {
    id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
    file_unified_data: {
      title_best: "Rhythms of the brain",
      author_best: "Gyorgy Buzsaki",
      year_best: "2006",
      language_codes: ["en"],
      extension_best: "pdf",
      filesize_best: 5692773,
      content_type_best: "book_nonfiction",
      identifiers_unified: {
        md5: ["003ae617fbaba357b52f2f0c2b6a21dd"],
        isbn13: ["9780195301069"],
      },
    },
  },
};

function startFixtureIndex() {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const text = await request.text();
      if (text.includes("md5:missing")) {
        return Response.json({ hits: { total: { value: 0 }, hits: [] } });
      }
      return Response.json({
        took: 4,
        hits: { total: { value: 1, relation: "eq" }, hits: [sampleHit] },
      });
    },
  });
  activeServers.push(server);
  return server;
}

describe("read-only catalog MCP server", () => {
  test("serves Streamable HTTP health, initialize, tools/list, and tools/call", async () => {
    const indexServer = startFixtureIndex();
    const mcpServer = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) =>
        runMcpRequest(request, {
          env: {},
          indexOrigin: indexServer.url.origin,
        }),
    });
    activeServers.push(mcpServer);

    const health = await fetch(`${mcpServer.url.origin}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true });

    const preflight = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "OPTIONS",
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");

    const init = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26" },
      }),
    });
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        serverInfo: { name: "the-world-library" },
      },
    });

    const notified = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });
    expect(notified.status).toBe(202);

    const listed = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    expect(await listed.json()).toMatchObject({
      id: 2,
      result: {
        tools: [{ name: "search_catalog" }, { name: "get_catalog_record" }],
      },
    });

    const searched = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "search_catalog",
          arguments: { query: "Rhythms of the brain", limit: 3 },
        },
      }),
    });
    expect(await searched.json()).toMatchObject({
      id: 3,
      result: {
        isError: false,
        structuredContent: {
          total: 1,
          results: [
            {
              id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
              title: "Rhythms of the brain",
            },
          ],
        },
      },
    });

    const missing = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "get_catalog_record",
          arguments: { id: "md5:missing" },
        },
      }),
    });
    expect(await missing.json()).toMatchObject({
      id: 4,
      result: {
        isError: true,
        structuredContent: { kind: "not-found" },
      },
    });
  });

  test("handles newline-delimited JSON-RPC over stdio including chunked frames and EOF tail", async () => {
    const indexServer = startFixtureIndex();
    const lines = [
      JSON.stringify({ jsonrpc: "2.0", id: "a", method: "ping" }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: "b",
        method: "tools/call",
        params: {
          name: "get_catalog_record",
          arguments: { id: "md5:003ae617fbaba357b52f2f0c2b6a21dd" },
        },
      }),
    ].join("\n");
    const bytes = new TextEncoder().encode(lines);
    const midpoint = Math.floor(bytes.byteLength / 2);
    const input = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, midpoint));
        controller.enqueue(bytes.subarray(midpoint));
        controller.close();
      },
    });
    const output: string[] = [];

    await runMcpServer({
      host: { env: {}, indexOrigin: indexServer.url.origin },
      input,
      writeLine: (line) => {
        output.push(line);
        return Promise.resolve();
      },
    });

    expect(output).toHaveLength(2);
    expect(JSON.parse(output[0] ?? "")).toEqual({
      jsonrpc: "2.0",
      id: "a",
      result: {},
    });
    expect(JSON.parse(output[1] ?? "")).toMatchObject({
      jsonrpc: "2.0",
      id: "b",
      result: {
        isError: false,
        structuredContent: {
          record: { id: "md5:003ae617fbaba357b52f2f0c2b6a21dd" },
        },
      },
    });
  });
});
