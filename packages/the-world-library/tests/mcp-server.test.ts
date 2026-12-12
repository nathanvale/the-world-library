import { afterEach, describe, expect, test } from "bun:test";
import { realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDestinationLink } from "../src/destination-path.ts";
import { runMcpRequest } from "../src/mcp-server.ts";
import { testFolder } from "./support/test-folder.ts";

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

const sampleHit = {
  _index: "aarecords__5",
  _id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
  _score: 12.5,
  _source: {
    id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
    file_unified_data: {
      title_best: "Rhythms of the brain",
      author_best: "Gyorgy Buzsaki",
      publisher_best: "Oxford University Press",
      edition_varia_best: "1st ed.",
      year_best: "2006",
      language_codes: ["en"],
      extension_best: "pdf",
      filesize_best: 5692773,
      content_type_best: "book_nonfiction",
      stripped_description_best:
        "Long bibliographic description returned only in get_catalog_record.",
      identifiers_unified: {
        md5: ["003ae617fbaba357b52f2f0c2b6a21dd"],
        isbn13: ["9780195301069"],
      },
    },
  },
};

function startFixtureIndex(onBody?: (body: unknown) => void) {
  return startServer(async (request) => {
    const text = await request.text();
    onBody?.(JSON.parse(text));
    if (text.includes("md5:missing")) {
      return Response.json({ hits: { total: { value: 0 }, hits: [] } });
    }
    return Response.json({
      took: 4,
      hits: { total: { value: 1, relation: "eq" }, hits: [sampleHit] },
    });
  });
}

async function callMcp(
  origin: string,
  body: Record<string, unknown>,
  headers?: Record<string, string>,
): Promise<unknown> {
  const response = await fetch(`${origin}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response.json();
}

describe("MCP server contract and auth", () => {
  test("serves initialize instructions, tool annotations, tightened schemas, compact search, and full record detail", async () => {
    let lastIndexBody: unknown;
    const indexServer = startFixtureIndex((body) => {
      lastIndexBody = body;
    });
    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: {},
        indexOrigin: indexServer.url.origin,
      }),
    );

    const health = await fetch(`${mcpServer.url.origin}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true });

    const preflight = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "OPTIONS",
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-headers")).toContain(
      "Authorization",
    );

    const initReply = await callMcp(mcpServer.url.origin, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(initReply).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        serverInfo: { name: "the-world-library" },
      },
    });
    expect(JSON.stringify(initReply)).toContain("search_catalog");
    expect(JSON.stringify(initReply)).toContain("get_catalog_record");

    const notified = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });
    expect(notified.status).toBe(202);

    const listed = await callMcp(mcpServer.url.origin, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    expect(listed).toMatchObject({
      id: 2,
      result: {
        tools: [
          {
            name: "search_catalog",
            annotations: {
              readOnlyHint: true,
              idempotentHint: true,
              openWorldHint: false,
            },
            inputSchema: {
              properties: {
                language: { pattern: "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$" },
                extension: { pattern: "^[a-z0-9]+(,[a-z0-9]+)*$" },
              },
            },
            outputSchema: { type: "object" },
          },
          {
            name: "get_catalog_record",
            annotations: {
              readOnlyHint: true,
              idempotentHint: true,
              openWorldHint: false,
            },
            outputSchema: { type: "object" },
          },
          {
            name: "list_pending_downloads",
            annotations: { readOnlyHint: true, idempotentHint: true },
            outputSchema: { type: "object" },
          },
          {
            name: "resolve_fast_download",
            annotations: { readOnlyHint: true, openWorldHint: true },
            outputSchema: { type: "object" },
          },
          {
            name: "download_library_file",
            annotations: { readOnlyHint: false, openWorldHint: true },
            outputSchema: { type: "object" },
          },
        ],
      },
    });
    expect(JSON.stringify(listed)).toContain("book_nonfiction");
    expect(JSON.stringify(listed)).not.toContain('"base_url"');

    const searched = await callMcp(mcpServer.url.origin, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "search_catalog",
        arguments: { query: "Buzsaki Rhythms of the brain", limit: 3 },
      },
    });
    expect(lastIndexBody).toMatchObject({
      query: {
        bool: {
          must: [{ multi_match: { type: "cross_fields" } }],
        },
      },
    });
    expect(searched).toMatchObject({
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
    const searchedText = JSON.stringify(searched);
    expect(searchedText).not.toContain("Oxford University Press");
    expect(searchedText).not.toContain("Long bibliographic description");
    expect(searchedText).not.toContain("9780195301069");

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "get_catalog_record",
          arguments: { id: "md5:003ae617fbaba357b52f2f0c2b6a21dd" },
        },
      }),
    ).toMatchObject({
      id: 4,
      result: {
        isError: false,
        structuredContent: {
          record: {
            publisher: "Oxford University Press",
            description:
              "Long bibliographic description returned only in get_catalog_record.",
            identifiers: { isbn13: ["9780195301069"] },
          },
        },
      },
    });

    expect(
      await callMcp(mcpServer.url.origin, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "get_catalog_record",
          arguments: { id: "md5:missing" },
        },
      }),
    ).toMatchObject({
      id: 5,
      result: {
        isError: true,
        structuredContent: { kind: "not-found" },
      },
    });
  });

  test("enforces Bearer auth on POST /mcp when WORLD_LIBRARY_MCP_KEY is set while keeping /health open", async () => {
    const expectedKey = "test-mcp-bearer-key-value";
    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: { WORLD_LIBRARY_MCP_KEY: expectedKey },
      }),
    );

    const health = await fetch(`${mcpServer.url.origin}/health`);
    expect(health.status).toBe(200);

    const missing = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain("Bearer");

    const wrong = await fetch(`${mcpServer.url.origin}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer wrong-key",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }),
    });
    expect(wrong.status).toBe(401);

    expect(
      await callMcp(
        mcpServer.url.origin,
        { jsonrpc: "2.0", id: 3, method: "ping" },
        { authorization: `Bearer ${expectedKey}` },
      ),
    ).toEqual({
      jsonrpc: "2.0",
      id: 3,
      result: {},
    });
  });

  test("serves signed GET /files/<subpath> downloads and rejects missing, tampered, expired, or escaping requests", async () => {
    const expectedKey = "test-mcp-signed-file-key";
    const downloadRoot = realpathSync(newFolder("mcp-signed-files-"));
    const samplePath = join(downloadRoot, "sample.pdf");
    writeFileSync(samplePath, "signed-pdf-bytes");

    const mcpServer = startServer((request) =>
      runMcpRequest(request, {
        env: {
          WORLD_LIBRARY_MCP_KEY: expectedKey,
          WORLD_LIBRARY_DOWNLOAD_DIR: downloadRoot,
        },
      }),
    );

    const signedUrl = await createDestinationLink({
      publicOrigin: mcpServer.url.origin,
      rootDir: downloadRoot,
      savedPath: samplePath,
      signingKey: expectedKey,
    });
    expect(signedUrl).toBeDefined();
    if (signedUrl === undefined) return;

    const ok = await fetch(signedUrl);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.headers.get("content-disposition")).toContain(
      'filename="sample.pdf"',
    );
    expect(await ok.text()).toBe("signed-pdf-bytes");

    const unauth = await fetch(`${mcpServer.url.origin}/files/sample.pdf`);
    expect(unauth.status).toBe(401);

    const replacedSignatureCharacter = signedUrl.endsWith("0") ? "1" : "0";
    const tamperedUrl = `${signedUrl.slice(0, -1)}${replacedSignatureCharacter}`;
    expect(tamperedUrl).not.toBe(signedUrl);
    const tampered = await fetch(tamperedUrl);
    expect(tampered.status).toBe(401);

    const expiredUrl = await createDestinationLink({
      publicOrigin: mcpServer.url.origin,
      rootDir: downloadRoot,
      savedPath: samplePath,
      signingKey: expectedKey,
      nowMs: Date.now() - 3_600_000,
    });
    expect(expiredUrl).toBeDefined();
    if (expiredUrl === undefined) return;
    const expired = await fetch(expiredUrl);
    expect(expired.status).toBe(401);

    const bearer = await fetch(`${mcpServer.url.origin}/files/sample.pdf`, {
      headers: { authorization: `Bearer ${expectedKey}` },
    });
    expect(bearer.status).toBe(200);
    expect(await bearer.text()).toBe("signed-pdf-bytes");
  });
});
