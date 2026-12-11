import { createHash } from "node:crypto";

type JourneyStep = {
  readonly step: string;
  readonly ok: boolean;
  readonly ms: number;
  readonly detail?: Record<string, unknown>;
  readonly error?: string;
};

type CatalogPick = {
  readonly id: string;
  readonly md5: string;
  readonly extension: string;
  readonly bytes: number;
};

const DEFAULT_MCP_URL = "https://books-mcp.nathanvale.com/mcp";
const DEFAULT_QUERY = "Nigella Express";
const EXPECTED_TOOL_COUNT = 5;

const mcpUrl = process.env.WORLD_LIBRARY_MCP_URL?.trim() || DEFAULT_MCP_URL;
const origin = mcpUrl.replace(/\/mcp$/, "");
const mcpKey = process.env.WORLD_LIBRARY_MCP_KEY ?? "";
const query = process.argv[2]?.trim() || DEFAULT_QUERY;
const steps: JourneyStep[] = [];
let requestId = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

async function timed<T>(
  name: string,
  run: () => Promise<{
    readonly value: T;
    readonly detail?: Record<string, unknown>;
  }>,
): Promise<T | undefined> {
  const started = performance.now();
  try {
    const { value, detail } = await run();
    steps.push({
      step: name,
      ok: true,
      ms: Math.round(performance.now() - started),
      ...(detail ? { detail } : {}),
    });
    return value;
  } catch (error) {
    steps.push({
      step: name,
      ok: false,
      ms: Math.round(performance.now() - started),
      error: String(error),
    });
    return undefined;
  }
}

async function postRpc(
  method: string,
  params: unknown,
  authorized: boolean,
): Promise<Response> {
  requestId += 1;
  return fetch(mcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(authorized ? { Authorization: `Bearer ${mcpKey}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
  });
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await postRpc("tools/call", { name, arguments: args }, true);
  if (response.status !== 200)
    throw new Error(`HTTP ${String(response.status)}`);
  const result = field(await response.json(), "result");
  const content = field(result, "structuredContent");
  if (field(result, "isError") === true || !isRecord(content)) {
    throw new Error(
      `tool error: ${JSON.stringify(content ?? result).slice(0, 300)}`,
    );
  }
  return content;
}

function smallestDownloadable(results: unknown): CatalogPick | undefined {
  if (!Array.isArray(results)) return undefined;
  const candidates: CatalogPick[] = results.flatMap((entry: unknown) => {
    const id = field(entry, "id");
    const md5 = field(entry, "md5");
    const bytes = field(entry, "filesize_bytes");
    const extension = field(entry, "extension");
    if (
      typeof id !== "string" ||
      typeof md5 !== "string" ||
      typeof bytes !== "number"
    )
      return [];
    return [
      {
        id,
        md5,
        bytes,
        extension: typeof extension === "string" ? extension : "bin",
      },
    ];
  });
  return candidates.toSorted((left, right) => left.bytes - right.bytes)[0];
}

await timed("health", async () => {
  const response = await fetch(`${origin}/health`);
  if (response.status !== 200)
    throw new Error(`HTTP ${String(response.status)}`);
  return { value: true };
});

await timed("refuses request without key", async () => {
  const response = await postRpc("tools/list", {}, false);
  if (response.status !== 401)
    throw new Error(`HTTP ${String(response.status)}`);
  return { value: true };
});

await timed("lists tools", async () => {
  const response = await postRpc("tools/list", {}, true);
  const tools = field(field(await response.json(), "result"), "tools");
  const count = Array.isArray(tools) ? tools.length : 0;
  if (count !== EXPECTED_TOOL_COUNT) throw new Error(`${String(count)} tools`);
  return { value: count };
});

const pick = await timed("search_catalog", async () => {
  const found = await callTool("search_catalog", {
    query,
    extension: "epub",
    limit: 10,
  });
  const chosen = smallestDownloadable(found.results);
  if (chosen === undefined) throw new Error("no downloadable epub in results");
  return {
    value: chosen,
    detail: {
      md5: chosen.md5,
      bytes: chosen.bytes,
      took_ms: found.took_ms,
      total: found.total,
    },
  };
});

await timed("get_catalog_record", async () => {
  if (pick === undefined) throw new Error("no record picked");
  return { value: await callTool("get_catalog_record", { id: pick.id }) };
});

const fileUrl = await timed("download_library_file", async () => {
  if (pick === undefined) throw new Error("no record picked");
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const saved = await callTool("download_library_file", {
    md5: pick.md5,
    out: `journey-check-${stamp}-${pick.md5}.${pick.extension}`,
  });
  const link = saved.file_url;
  if (typeof link !== "string") throw new Error("no file_url");
  return { value: link };
});

await timed("signed file link matches MD5", async () => {
  if (fileUrl === undefined || pick === undefined)
    throw new Error("no file_url");
  const response = await fetch(fileUrl);
  if (response.status !== 200)
    throw new Error(`HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = createHash("md5").update(bytes).digest("hex");
  if (digest !== pick.md5)
    throw new Error(`md5 ${digest} differs from ${pick.md5}`);
  return { value: true, detail: { bytes: bytes.length } };
});

await timed("refuses tampered file link", async () => {
  if (fileUrl === undefined) throw new Error("no file_url");
  const response = await fetch(fileUrl.replace(/sig=[^&]+/, "sig=0000"));
  if (response.status === 200) throw new Error("tampered link served the file");
  return { value: true, detail: { status: response.status } };
});

await timed("no pending downloads", async () => {
  const pending = await callTool("list_pending_downloads", {});
  const unfinished = Array.isArray(pending.unfinished)
    ? pending.unfinished.length
    : -1;
  if (unfinished !== 0) throw new Error(`${String(unfinished)} unfinished`);
  return { value: true };
});

const failed = steps.filter((entry) => !entry.ok).length;
process.stdout.write(
  `${JSON.stringify({ url: mcpUrl, at: new Date().toISOString(), failed, steps }, null, 1)}\n`,
);
process.exitCode = failed === 0 ? 0 : 1;
