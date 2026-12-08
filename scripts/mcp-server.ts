import type { CatalogIndexHost } from "../src/catalog-index.ts";
import { runMcpRequest, runMcpServer } from "../src/mcp-server.ts";

const DEFAULT_MCP_HOST = "127.0.0.1";
const DEFAULT_MCP_PORT = 8787;

function parseCliFlag(
  argv: readonly string[],
  flag: string,
): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  return argv[index + 1];
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_MCP_PORT;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(`Invalid MCP port: ${raw}.`);
  }
  return parsed;
}

async function writeStdoutLine(line: string): Promise<void> {
  await Bun.write(Bun.stdout, `${line}\n`);
}

async function runMain(argv: readonly string[]): Promise<void> {
  const transport = parseCliFlag(argv, "--transport") ?? "http";
  const indexOrigin = parseCliFlag(argv, "--index-url");
  const host: CatalogIndexHost = {
    env: process.env,
    indexOrigin,
  };
  if (transport === "stdio") {
    const controller = new AbortController();
    const stop = () => {
      controller.abort();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    try {
      await runMcpServer({
        host,
        input: Bun.stdin.stream(),
        writeLine: writeStdoutLine,
        signal: controller.signal,
      });
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
    return;
  }
  if (transport !== "http") {
    throw new Error(
      `Unsupported MCP transport: ${transport}. Expected http or stdio.`,
    );
  }
  const hostname =
    parseCliFlag(argv, "--host") ??
    process.env.WORLD_LIBRARY_MCP_HOST ??
    DEFAULT_MCP_HOST;
  const port = parsePort(
    parseCliFlag(argv, "--port") ?? process.env.WORLD_LIBRARY_MCP_PORT,
  );
  const server = Bun.serve({
    hostname,
    port,
    fetch: (request) => runMcpRequest(request, host),
  });
  await Bun.write(
    Bun.stderr,
    `the-world-library MCP server listening on http://${hostname}:${String(server.port)}/mcp\n`,
  );
  await new Promise<void>((resolve) => {
    const shutdown = () => {
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
      void server.stop(false).finally(resolve);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}

if (import.meta.main) {
  try {
    await runMain(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await Bun.write(Bun.stderr, `mcp-server error: ${message}\n`);
    process.exitCode = 1;
  }
}
