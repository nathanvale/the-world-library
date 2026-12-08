import type { JsonValue } from "agent-cli-kernel";
import {
  type CatalogIndexHost,
  readCatalogRecord,
  searchCatalogIndex,
} from "./catalog-index.ts";
import {
  catalogRecordResult,
  parseRecord,
  readLimitBytes,
  readRecordKey,
} from "./catalog-record.ts";
import { mcpCatalogServer } from "./mcp-catalog.ts";

const MCP_PROTOCOL_VERSION = "2025-03-26";
const MCP_SERVER_NAME = "the-world-library";
const MCP_SERVER_VERSION = "0.1.0";
const MAX_MCP_REQUEST_BYTES = 256 * 1024;

type JsonRpcId = string | number | null;

type McpStdioOptions = {
  readonly host: CatalogIndexHost;
  readonly input: ReadableStream<Uint8Array>;
  readonly writeLine: (line: string) => Promise<void>;
  readonly signal?: AbortSignal | undefined;
};

type StdioState = {
  buffer: string;
  lineBytes: number;
  oversized: boolean;
};

function optionalString(record: object, key: string): string | undefined {
  const value = readRecordKey(record, key);
  return typeof value === "string" ? value : undefined;
}

function optionalInteger(record: object, key: string): number | undefined {
  const value = readRecordKey(record, key);
  return typeof value === "number" && Number.isInteger(value)
    ? value
    : undefined;
}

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

function toolResult(payload: JsonValue, isError: boolean): JsonValue {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError,
  };
}

async function runSearchTool(
  args: object,
  host: CatalogIndexHost,
): Promise<JsonValue> {
  const query = optionalString(args, "query");
  if (query === undefined) {
    return toolResult(
      { error: "Missing required string argument: query." },
      true,
    );
  }
  const outcome = await searchCatalogIndex(
    {
      query,
      language: optionalString(args, "language"),
      extension: optionalString(args, "extension"),
      contentType: optionalString(args, "content_type"),
      yearFrom: optionalInteger(args, "year_from"),
      yearTo: optionalInteger(args, "year_to"),
      limit: optionalInteger(args, "limit"),
      offset: optionalInteger(args, "offset"),
    },
    host,
  );
  if (outcome.kind !== "completed") {
    return toolResult({ error: outcome.message, kind: outcome.kind }, true);
  }
  return toolResult(
    {
      query: outcome.query.value,
      total: outcome.total,
      took_ms: outcome.tookMs,
      limit: outcome.limit.value,
      offset: outcome.offset.value,
      results: outcome.records.map(catalogRecordResult),
    },
    false,
  );
}

async function runRecordTool(
  args: object,
  host: CatalogIndexHost,
): Promise<JsonValue> {
  const id = optionalString(args, "id");
  if (id === undefined) {
    return toolResult({ error: "Missing required string argument: id." }, true);
  }
  const outcome = await readCatalogRecord({ id }, host);
  if (outcome.kind === "not-found") {
    return toolResult(
      {
        error: `Catalog record not found: ${outcome.id.value}.`,
        kind: "not-found",
      },
      true,
    );
  }
  if (outcome.kind !== "found") {
    return toolResult({ error: outcome.message, kind: outcome.kind }, true);
  }
  return toolResult({ record: catalogRecordResult(outcome.record) }, false);
}

async function dispatchToolsCall(
  id: JsonRpcId,
  message: object,
  host: CatalogIndexHost,
): Promise<JsonValue> {
  const params = parseRecord(readRecordKey(message, "params"));
  const name =
    params === undefined ? undefined : optionalString(params, "name");
  if (name === undefined) {
    return rpcError(id, -32602, "Missing tool name in tools/call params.");
  }
  const rawArgs =
    params === undefined ? undefined : readRecordKey(params, "arguments");
  const args = rawArgs === undefined ? {} : parseRecord(rawArgs);
  if (args === undefined) {
    return rpcError(id, -32602, "Tool arguments must be a JSON object.");
  }
  if (name === "search_catalog") {
    return rpcSuccess(id, await runSearchTool(args, host));
  }
  if (name === "get_catalog_record") {
    return rpcSuccess(id, await runRecordTool(args, host));
  }
  return rpcSuccess(id, toolResult({ error: `Unknown tool: ${name}.` }, true));
}

async function dispatchMethod(
  id: JsonRpcId,
  method: string,
  message: object,
  host: CatalogIndexHost,
): Promise<JsonValue> {
  if (method === "initialize") {
    return rpcSuccess(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    });
  }
  if (method === "ping") return rpcSuccess(id, {});
  if (method === "tools/list") {
    return rpcSuccess(id, { tools: mcpCatalogServer });
  }
  if (method === "tools/call") return dispatchToolsCall(id, message, host);
  return rpcError(id, -32601, `Method not found: ${method}.`);
}

async function handleMcpMessage(
  rawMessage: unknown,
  host: CatalogIndexHost,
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
  const method = optionalString(message, "method");
  if (method === undefined) {
    return id === undefined
      ? null
      : rpcError(id, -32600, "Missing JSON-RPC method.");
  }
  if (!hasId || id === undefined) return null;
  return dispatchMethod(id, method, message, host);
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, GET, OPTIONS",
    "access-control-allow-headers": "Content-Type, Accept, Mcp-Session-Id",
  };
}

function routePrecheck(request: Request): Response | undefined {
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
  return undefined;
}

async function handleJsonPayload(
  parsed: unknown,
  host: CatalogIndexHost,
): Promise<Response> {
  if (!Array.isArray(parsed)) {
    const reply = await handleMcpMessage(parsed, host);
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
    const reply = await handleMcpMessage(entry, host);
    if (reply !== null) replies.push(reply);
  }
  return replies.length === 0
    ? new Response(null, { status: 202, headers: corsHeaders() })
    : Response.json(replies, { status: 200, headers: corsHeaders() });
}

export async function runMcpRequest(
  request: Request,
  host: CatalogIndexHost,
): Promise<Response> {
  const shortCircuit = routePrecheck(request);
  if (shortCircuit !== undefined) return shortCircuit;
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
  return handleJsonPayload(parsed, { ...host, signal: request.signal });
}

function isBrokenPipe(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === "EPIPE"
  );
}

async function writeSafeLine(
  line: string,
  writeLine: (line: string) => Promise<void>,
): Promise<boolean> {
  try {
    await writeLine(line);
    return true;
  } catch (error) {
    if (isBrokenPipe(error)) return false;
    throw error;
  }
}

async function dispatchStdioLine(
  line: string,
  host: CatalogIndexHost,
  writeLine: (line: string) => Promise<void>,
): Promise<boolean> {
  const trimmed = line.trim();
  if (trimmed === "") return true;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return writeSafeLine(
      JSON.stringify(rpcError(null, -32700, "Parse error: invalid JSON.")),
      writeLine,
    );
  }
  const reply = await handleMcpMessage(parsed, host);
  if (reply === null) return true;
  return writeSafeLine(JSON.stringify(reply), writeLine);
}

async function consumeStdioDecoded(
  decoded: string,
  state: StdioState,
  encoder: TextEncoder,
  options: McpStdioOptions,
): Promise<boolean> {
  let cursor = 0;
  for (;;) {
    const newline = decoded.indexOf("\n", cursor);
    if (newline < 0) {
      const tail = decoded.slice(cursor);
      state.lineBytes += encoder.encode(tail).byteLength;
      if (state.lineBytes > MAX_MCP_REQUEST_BYTES) {
        state.oversized = true;
        state.buffer = "";
      } else if (!state.oversized) {
        state.buffer += tail;
      }
      return true;
    }
    const piece = decoded.slice(cursor, newline);
    state.lineBytes += encoder.encode(piece).byteLength;
    const ok =
      state.oversized || state.lineBytes > MAX_MCP_REQUEST_BYTES
        ? await writeSafeLine(
            JSON.stringify(
              rpcError(
                null,
                -32600,
                `Request line exceeded ${String(MAX_MCP_REQUEST_BYTES)} bytes.`,
              ),
            ),
            options.writeLine,
          )
        : await dispatchStdioLine(
            `${state.buffer}${piece}`,
            { ...options.host, signal: options.signal },
            options.writeLine,
          );
    state.buffer = "";
    state.lineBytes = 0;
    state.oversized = false;
    if (!ok) return false;
    cursor = newline + 1;
  }
}

export async function runMcpServer(options: McpStdioOptions): Promise<void> {
  const reader = options.input.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const encoder = new TextEncoder();
  const state: StdioState = { buffer: "", lineBytes: 0, oversized: false };
  try {
    for (;;) {
      if (options.signal?.aborted) break;
      const next: { readonly done: boolean; readonly value?: unknown } =
        await reader.read();
      if (next.done) break;
      if (!(next.value instanceof Uint8Array)) continue;
      const decoded = decoder.decode(next.value, { stream: true });
      const keepGoing = await consumeStdioDecoded(
        decoded,
        state,
        encoder,
        options,
      );
      if (!keepGoing) return;
    }
    const tail = `${state.buffer}${decoder.decode()}`;
    if (!state.oversized && tail.trim() !== "") {
      await dispatchStdioLine(
        tail,
        { ...options.host, signal: options.signal },
        options.writeLine,
      );
    }
  } finally {
    reader.releaseLock();
  }
}
