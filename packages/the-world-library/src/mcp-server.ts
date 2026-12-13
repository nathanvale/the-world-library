import { createHash, timingSafeEqual } from "node:crypto";
import { stat } from "node:fs/promises";
import type { JsonValue } from "agent-cli-kernel";
import {
  type CatalogIndexHost,
  readCatalogRecord,
  searchCatalogIndex,
} from "./catalog-index.ts";
import {
  catalogRecordResult,
  catalogSearchResult,
  parseRecord,
  readLimitBytes,
  readRecordKey,
} from "./catalog-record.ts";
import {
  createDestinationName,
  parseDestinationLink,
  readDestinationKind,
  resolveDestinationPath,
} from "./destination-path.ts";
import { type ToolCallLog, runToolCallLog } from "./tool-call-log.ts";
import { mcpCatalogServer, parseMcpServerName } from "./mcp-catalog.ts";
import {
  type McpDownloadResult,
  createMcpResult,
  readMcpArgument,
  readMcpIndex,
  runMcpDownload,
} from "./mcp-download.ts";
import type { LibraryDownloadHost } from "./pending-download.ts";

const MCP_PROTOCOL_VERSION = "2025-03-26";
const MCP_SERVER_NAME = "the-world-library";
const MCP_SERVER_VERSION = "0.1.0";
const MAX_MCP_REQUEST_BYTES = 256 * 1024;
const FILES_PREFIX = "/files/";
const MCP_SERVER_INSTRUCTIONS = [
  "Decompose natural-language catalog requests into structured slots before calling search_catalog: move file format (extension), ISO language code (language), publication years (year_from/year_to), and material category (content_type) out of query and into their dedicated filter arguments.",
  "Use search_catalog first; it returns compact metadata summaries without long descriptions or full identifier lists. Call get_catalog_record with one exact id (for example md5:<32-hex>) only when you need publisher, edition, description, ISBN, or DOI detail.",
  "If search_catalog returns zero hits, broaden systematically by dropping optional filters one at a time (content_type, then extension, then year_from/year_to, then language) and shortening query to core title and author surname.",
  "Only call resolve_fast_download or download_library_file when the user asks to resolve or save a confirmed 32-hex MD5 digest; use list_pending_downloads to inspect unfinished downloads.",
].join(" ");

type JsonRpcId = string | number | null;

type McpServerHost = CatalogIndexHost &
  LibraryDownloadHost & { readonly writeCallLog?: ToolCallLog | undefined };

function parseRpcId(value: unknown): JsonRpcId | undefined {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return value;
  }
  return undefined;
}

function rpcSuccess(id: JsonRpcId, result: JsonValue): JsonValue {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string): JsonValue {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, GET, OPTIONS",
    "access-control-allow-headers":
      "Authorization, Content-Type, Accept, Mcp-Session-Id",
  };
}

function digestBytes(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function hasValidBearer(request: Request, expectedKey: string): boolean {
  const header = request.headers.get("authorization");
  const match = header === null ? null : /^Bearer\s+(.+)$/i.exec(header);
  const supplied = match?.[1]?.trim();
  if (supplied === undefined || supplied === "") return false;
  return timingSafeEqual(digestBytes(supplied), digestBytes(expectedKey));
}

function unauthorizedResponse(): Response {
  return Response.json(
    {
      error:
        "Unauthorized. Supply Authorization: Bearer <WORLD_LIBRARY_MCP_KEY>.",
    },
    {
      status: 401,
      headers: {
        ...corsHeaders(),
        "www-authenticate": 'Bearer realm="the-world-library-mcp"',
      },
    },
  );
}

function resolvePublicOrigin(request: Request, host: McpServerHost): string {
  const configured = host.env.WORLD_LIBRARY_MCP_URL?.trim();
  if (configured !== undefined && configured !== "") {
    try {
      return new URL(configured).origin;
    } catch {
      return new URL(request.url).origin;
    }
  }
  return new URL(request.url).origin;
}

function decodeFileRelativePath(pathname: string): string | undefined {
  const raw = pathname.slice(FILES_PREFIX.length);
  if (raw === "") return undefined;
  const decodedSegments: string[] = [];
  for (const segment of raw.split("/")) {
    if (segment === "" || segment === "." || segment === "..") return undefined;
    try {
      const decoded = decodeURIComponent(segment);
      if (
        decoded.includes("/") ||
        decoded.includes("\\") ||
        decoded.includes("\0")
      ) {
        return undefined;
      }
      decodedSegments.push(decoded);
    } catch {
      return undefined;
    }
  }
  return decodedSegments.join("/");
}

async function handleFileDownload(
  request: Request,
  url: URL,
  host: McpServerHost,
): Promise<Response> {
  const relativePath = decodeFileRelativePath(url.pathname);
  if (relativePath === undefined) {
    return Response.json(
      { error: "Invalid file path." },
      { status: 400, headers: corsHeaders() },
    );
  }
  const expectedKey = host.env.WORLD_LIBRARY_MCP_KEY?.trim();
  if (expectedKey !== undefined && expectedKey !== "") {
    const allowedByBearer = hasValidBearer(request, expectedKey);
    const allowedBySignature = parseDestinationLink({
      relativePath,
      url,
      signingKey: expectedKey,
    });
    if (!allowedByBearer && !allowedBySignature) {
      return unauthorizedResponse();
    }
  }
  const confined = await resolveDestinationPath({
    rootDir: host.env.WORLD_LIBRARY_DOWNLOAD_DIR,
    requestedOut: relativePath,
  });
  if (confined.kind !== "ok") {
    return Response.json(
      { error: confined.message },
      {
        status: confined.kind === "config-missing" ? 503 : 400,
        headers: corsHeaders(),
      },
    );
  }
  try {
    const info = await stat(confined.path);
    if (!info.isFile()) {
      return Response.json(
        { error: "File not found." },
        { status: 404, headers: corsHeaders() },
      );
    }
  } catch {
    return Response.json(
      { error: "File not found." },
      { status: 404, headers: corsHeaders() },
    );
  }
  const safeName = createDestinationName(confined.path);
  return new Response(Bun.file(confined.path), {
    status: 200,
    headers: {
      ...corsHeaders(),
      "content-type": readDestinationKind(confined.path),
      "content-disposition": `attachment; filename="${safeName}"`,
      "cache-control": "private, no-store",
    },
  });
}

async function runSearchTool(
  args: object,
  host: CatalogIndexHost,
): Promise<McpDownloadResult> {
  const query = readMcpArgument(args, "query");
  if (query === undefined) {
    return {
      kind: "error",
      result: { error: "Missing required string argument: query." },
    };
  }
  const outcome = await searchCatalogIndex(
    {
      query,
      language: readMcpArgument(args, "language"),
      extension: readMcpArgument(args, "extension"),
      contentType: readMcpArgument(args, "content_type"),
      yearFrom: readMcpIndex(args, "year_from"),
      yearTo: readMcpIndex(args, "year_to"),
      limit: readMcpIndex(args, "limit"),
      offset: readMcpIndex(args, "offset"),
      ranking: readMcpArgument(args, "ranking"),
    },
    host,
  );
  if (outcome.kind !== "completed") {
    return {
      kind: "error",
      result: { error: outcome.message, kind: outcome.kind },
    };
  }
  return {
    kind: "ok",
    result: {
      query: outcome.query.value,
      total: outcome.total,
      took_ms: outcome.tookMs,
      limit: outcome.limit.value,
      offset: outcome.offset.value,
      results: outcome.records.map(catalogSearchResult),
    },
  };
}

async function runRecordTool(
  args: object,
  host: CatalogIndexHost,
): Promise<McpDownloadResult> {
  const id = readMcpArgument(args, "id");
  if (id === undefined) {
    return {
      kind: "error",
      result: { error: "Missing required string argument: id." },
    };
  }
  const outcome = await readCatalogRecord({ id }, host);
  if (outcome.kind === "not-found") {
    return {
      kind: "error",
      result: {
        error: `Catalog record not found: ${outcome.id.value}.`,
        kind: "not-found",
      },
    };
  }
  if (outcome.kind !== "found") {
    return {
      kind: "error",
      result: { error: outcome.message, kind: outcome.kind },
    };
  }
  return {
    kind: "ok",
    result: { record: catalogRecordResult(outcome.record) },
  };
}

async function dispatchToolsCall(options: {
  readonly id: JsonRpcId;
  readonly message: object;
  readonly host: McpServerHost;
  readonly publicOrigin: string;
}): Promise<JsonValue> {
  const params = parseRecord(readRecordKey(options.message, "params"));
  const rawName =
    params === undefined ? undefined : readMcpArgument(params, "name");
  if (rawName === undefined) {
    return rpcError(
      options.id,
      -32602,
      "Missing tool name in tools/call params.",
    );
  }
  const rawArgs =
    params === undefined ? undefined : readRecordKey(params, "arguments");
  const args = rawArgs === undefined ? {} : parseRecord(rawArgs);
  if (args === undefined) {
    return rpcError(
      options.id,
      -32602,
      "Tool arguments must be a JSON object.",
    );
  }
  const toolName = parseMcpServerName(rawName);
  if (toolName === undefined) {
    return rpcSuccess(
      options.id,
      createMcpResult({
        kind: "error",
        result: { error: `Unknown tool: ${rawName}.` },
      }),
    );
  }
  const result = await runToolCallLog({
    tool: toolName,
    writeCallLog: options.host.writeCallLog,
    run: () => runTool(toolName, args, options),
  });
  return rpcSuccess(options.id, createMcpResult(result));
}

function runTool(
  toolName: NonNullable<ReturnType<typeof parseMcpServerName>>,
  args: object,
  options: { readonly host: McpServerHost; readonly publicOrigin: string },
): Promise<McpDownloadResult> {
  switch (toolName) {
    case "search_catalog":
      return runSearchTool(args, options.host);
    case "get_catalog_record":
      return runRecordTool(args, options.host);
    case "list_pending_downloads":
    case "resolve_fast_download":
    case "download_library_file":
      return runMcpDownload({
        name: toolName,
        args,
        host: options.host,
        publicOrigin: options.publicOrigin,
      });
    default: {
      const unhandled: never = toolName;
      return unhandled;
    }
  }
}

async function dispatchMethod(options: {
  readonly id: JsonRpcId;
  readonly method: string;
  readonly message: object;
  readonly host: McpServerHost;
  readonly publicOrigin: string;
}): Promise<JsonValue> {
  if (options.method === "initialize") {
    return rpcSuccess(options.id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
      instructions: MCP_SERVER_INSTRUCTIONS,
    });
  }
  if (options.method === "ping") return rpcSuccess(options.id, {});
  if (options.method === "tools/list") {
    return rpcSuccess(options.id, { tools: [...mcpCatalogServer] });
  }
  if (options.method === "tools/call") {
    return dispatchToolsCall({
      id: options.id,
      message: options.message,
      host: options.host,
      publicOrigin: options.publicOrigin,
    });
  }
  return rpcError(options.id, -32601, `Method not found: ${options.method}.`);
}

async function handleMcpMessage(
  rawMessage: unknown,
  host: McpServerHost,
  publicOrigin: string,
): Promise<JsonValue | null> {
  const message = parseRecord(rawMessage);
  if (message === undefined || readRecordKey(message, "jsonrpc") !== "2.0") {
    return rpcError(null, -32600, "Invalid JSON-RPC 2.0 request.");
  }
  const hasId = Object.hasOwn(message, "id");
  const id = hasId ? parseRpcId(readRecordKey(message, "id")) : undefined;
  if (hasId && id === undefined) {
    return rpcError(null, -32600, "Invalid JSON-RPC id.");
  }
  const method = readMcpArgument(message, "method");
  if (method === undefined) {
    return id === undefined
      ? null
      : rpcError(id, -32600, "Missing JSON-RPC method.");
  }
  if (!hasId || id === undefined) return null;
  return dispatchMethod({ id, method, message, host, publicOrigin });
}

async function handleJsonPayload(
  parsed: unknown,
  host: McpServerHost,
  publicOrigin: string,
): Promise<Response> {
  if (!Array.isArray(parsed)) {
    const reply = await handleMcpMessage(parsed, host, publicOrigin);
    return reply === null
      ? new Response(null, { status: 202, headers: corsHeaders() })
      : Response.json(reply, { status: 200, headers: corsHeaders() });
  }
  if (parsed.length === 0) {
    return Response.json(
      rpcError(null, -32600, "Invalid empty JSON-RPC batch."),
      { status: 400, headers: corsHeaders() },
    );
  }
  const replies: JsonValue[] = [];
  for (const entry of parsed) {
    const reply = await handleMcpMessage(entry, host, publicOrigin);
    if (reply !== null) replies.push(reply);
  }
  return replies.length === 0
    ? new Response(null, { status: 202, headers: corsHeaders() })
    : Response.json(replies, { status: 200, headers: corsHeaders() });
}

export async function runMcpRequest(
  request: Request,
  host: McpServerHost,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json(
      {
        ok: true,
        service: `${MCP_SERVER_NAME}-mcp`,
        version: MCP_SERVER_VERSION,
      },
      { status: 200, headers: corsHeaders() },
    );
  }
  if (request.method === "GET" && url.pathname.startsWith(FILES_PREFIX)) {
    return handleFileDownload(request, url, host);
  }
  if (url.pathname !== "/mcp") {
    return Response.json(
      { error: "Not found. Send MCP JSON-RPC requests to POST /mcp." },
      { status: 404, headers: corsHeaders() },
    );
  }
  if (request.method !== "POST") {
    return Response.json(
      { error: "Method not allowed. Use POST /mcp." },
      { status: 405, headers: { ...corsHeaders(), allow: "POST, OPTIONS" } },
    );
  }
  const expectedKey = host.env.WORLD_LIBRARY_MCP_KEY?.trim();
  if (
    expectedKey !== undefined &&
    expectedKey !== "" &&
    !hasValidBearer(request, expectedKey)
  ) {
    return unauthorizedResponse();
  }
  const read = await readLimitBytes({
    headers: request.headers,
    body: request.body,
    maxBytes: MAX_MCP_REQUEST_BYTES,
    label: "Request body",
  });
  if (!read.ok) {
    return Response.json(rpcError(null, -32600, read.message), {
      status: 413,
      headers: corsHeaders(),
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8").decode(read.bytes));
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error: invalid JSON."), {
      status: 400,
      headers: corsHeaders(),
    });
  }
  return handleJsonPayload(
    parsed,
    { ...host, signal: request.signal },
    resolvePublicOrigin(request, host),
  );
}
