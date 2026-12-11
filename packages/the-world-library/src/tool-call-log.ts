import { randomUUID } from "node:crypto";
import { parseRecord, readRecordKey } from "./catalog-record.ts";
import type { McpDownloadResult } from "./mcp-download.ts";

export type ToolCallLog = (line: string) => void;

function readCauseCode(result: McpDownloadResult): string | null {
  if (result.kind === "ok") return null;
  const record = parseRecord(result.result);
  if (record === undefined) return null;
  const cause =
    readRecordKey(record, "cause_code") ?? readRecordKey(record, "kind");
  return typeof cause === "string" ? cause : null;
}

export async function runToolCallLog(options: {
  readonly tool: string;
  readonly writeCallLog: ToolCallLog | undefined;
  readonly run: () => Promise<McpDownloadResult>;
}): Promise<McpDownloadResult> {
  const { writeCallLog } = options;
  if (writeCallLog === undefined) return options.run();
  const call = randomUUID();
  const startedAt = performance.now();
  writeCallLog(
    JSON.stringify({
      event: "tool_call_started",
      at: new Date().toISOString(),
      call,
      tool: options.tool,
    }),
  );
  let outcome: McpDownloadResult["kind"] | "threw" = "threw";
  let causeCode: string | null = null;
  try {
    const result = await options.run();
    outcome = result.kind;
    causeCode = readCauseCode(result);
    return result;
  } finally {
    writeCallLog(
      JSON.stringify({
        event: "tool_call_finished",
        at: new Date().toISOString(),
        call,
        tool: options.tool,
        duration_ms: Math.round(performance.now() - startedAt),
        outcome,
        cause_code: causeCode,
      }),
    );
  }
}
