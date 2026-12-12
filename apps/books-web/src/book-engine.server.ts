import { type BookFileLink, isRecord, parseBookFileLink } from "./book-card";

const defaultEngineUrl = "https://books-mcp.nathanvale.com/mcp";

export type EngineFetch = (url: string, init: RequestInit) => Promise<Response>;

type BookEngine = {
  readonly download: (md5: string, out: string) => Promise<BookFileLink>;
  readonly record: (md5: string) => Promise<unknown>;
};

type BookEngineSettings = {
  readonly url: string;
  readonly key: string;
  readonly fetch: EngineFetch;
};

export function bookEngineLink(): string {
  return process.env.WORLD_LIBRARY_MCP_URL?.trim() || defaultEngineUrl;
}

export function bookEngineSettingsFromEnvironment(): BookEngineSettings {
  const key = process.env.WORLD_LIBRARY_MCP_KEY?.trim() ?? "";
  if (key.length === 0) {
    throw new Error(
      "WORLD_LIBRARY_MCP_KEY is not set for the books-web server process",
    );
  }
  return {
    url: bookEngineLink(),
    key,
    fetch: (url, init) => fetch(url, init),
  };
}

export function createBookEngine(settings: BookEngineSettings): BookEngine {
  let requestId = 0;

  async function callTool(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    requestId += 1;
    const response = await settings.fetch(settings.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${settings.key}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: requestId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    if (!response.ok) {
      throw new Error(`${name} failed with HTTP ${String(response.status)}`);
    }
    const reply: unknown = await response.json();
    const result = isRecord(reply) ? reply.result : undefined;
    if (!isRecord(result)) throw new Error(`${name} returned no result`);
    if (result.isError === true) {
      throw new Error(
        `${name} refused: ${JSON.stringify(result.structuredContent)}`,
      );
    }
    return result.structuredContent;
  }

  return {
    download: async (md5, out) =>
      parseBookFileLink(await callTool("download_library_file", { md5, out })),
    record: (md5) => callTool("get_catalog_record", { id: `md5:${md5}` }),
  };
}
