import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import type { JsonValue } from "agent-cli-kernel";
import { contractFor, runInProcess } from "agent-cli-kernel";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { parseRecord, readRecordKey } from "./catalog-record.ts";
import {
  createDestinationFolder,
  createDestinationLink,
  readDestinationKind,
} from "./destination-path.ts";
import { parseRecordDigest, resolveFastDownload } from "./fast-download.ts";
import { libraryCauses } from "./library-causes.ts";
import {
  inspectDestinationPath,
  readDestinationLibraryFile,
} from "./library-file.ts";
import {
  type LibraryDownloadHost,
  createLibraryDownload,
  createPendingDownload,
  readPendingDownload,
  resolvePendingDownloadPath,
} from "./pending-download.ts";

const cliName = "the-world-library";
const pendingIdentity = "the-world-library.pending";

type McpResourceLink = {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string;
};

export type McpDownloadResult =
  | {
      readonly kind: "ok";
      readonly result: JsonValue;
      readonly links?: readonly McpResourceLink[] | undefined;
    }
  | { readonly kind: "error"; readonly result: JsonValue };

type McpDownloadName =
  | "list_pending_downloads"
  | "resolve_fast_download"
  | "download_library_file";

type McpDownloadCall = {
  readonly name: McpDownloadName;
  readonly args: object;
  readonly host: LibraryDownloadHost;
  readonly publicOrigin: string;
};

type LibraryDownloadRequest = {
  readonly md5: string;
  readonly out: string;
  readonly overwrite?: boolean | undefined;
  readonly pathIndex?: number | undefined;
  readonly domainIndex?: number | undefined;
};

const pendingAllowedKeys = new Set<string>([]);
const resolveAllowedKeys = new Set<string>([
  "md5",
  "path_index",
  "domain_index",
]);
const downloadAllowedKeys = new Set<string>([
  "md5",
  "out",
  "overwrite",
  "path_index",
  "domain_index",
]);

export function readMcpArgument(
  record: object,
  key: string,
): string | undefined {
  const value = readRecordKey(record, key);
  return typeof value === "string" ? value : undefined;
}

export function readMcpIndex(record: object, key: string): number | undefined {
  const value = readRecordKey(record, key);
  return typeof value === "number" && Number.isInteger(value)
    ? value
    : undefined;
}

function optionalBoolean(record: object, key: string): boolean | undefined {
  const value = readRecordKey(record, key);
  return typeof value === "boolean" ? value : undefined;
}

function findUnexpectedKey(
  args: object,
  allowed: ReadonlySet<string>,
): string | undefined {
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) return key;
  }
  return undefined;
}

function recoveryForCause(causeCode: string): {
  readonly retryable: boolean;
  readonly repair: string;
} {
  switch (causeCode) {
    case "DOMAIN_LIBRARY_DESTINATION_EXISTS":
      return {
        retryable: false,
        repair:
          "Choose a different filename in out, or ask the user for explicit approval before retrying with overwrite: true.",
      };
    case "DOMAIN_LIBRARY_DOWNLOAD_HELD":
      return {
        retryable: true,
        repair:
          "Wait briefly and retry, or call list_pending_downloads to inspect active downloads.",
      };
    case "DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED":
    case "DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED":
      return {
        retryable: false,
        repair:
          "Call list_pending_downloads to inspect the unfinished download blocking this destination, or choose a different filename.",
      };
    case "DOMAIN_LIBRARY_DIGEST_MISMATCH":
    case "DOMAIN_LIBRARY_NETWORK_FAILED":
      return {
        retryable: true,
        repair:
          "Retry once or try a different domain_index if the download server returned interrupted or mismatched bytes.",
      };
    case "DOMAIN_LIBRARY_UPSTREAM_REFUSED":
      return {
        retryable: false,
        repair:
          "Check remaining daily quota or try a different path_index/domain_index only if the upstream error indicates an unavailable source.",
      };
    case "DOMAIN_LIBRARY_CONFIG_MISSING":
      return {
        retryable: false,
        repair:
          "Configure WORLD_LIBRARY_BASE_URL, WORLD_LIBRARY_API_KEY, and WORLD_LIBRARY_DOWNLOAD_DIR on the MCP server host.",
      };
    case "DOMAIN_LIBRARY_STATE_UNAVAILABLE":
      return {
        retryable: false,
        repair:
          "Verify WORLD_LIBRARY_STATE_DIR permissions and disk health on the MCP server host.",
      };
    default:
      return {
        retryable: false,
        repair:
          "Fix the invalid argument according to the tool inputSchema and retry.",
      };
  }
}

function errorResult(options: {
  readonly error: string;
  readonly kind: string;
  readonly causeCode: string;
}): McpDownloadResult {
  const recovery = recoveryForCause(options.causeCode);
  return {
    kind: "error",
    result: {
      error: options.error,
      kind: options.kind,
      cause_code: options.causeCode,
      retryable: recovery.retryable,
      repair: recovery.repair,
    },
  };
}

function resolveKindToCause(kind: string): string {
  switch (kind) {
    case "config-missing":
      return "DOMAIN_LIBRARY_CONFIG_MISSING";
    case "invalid-input":
      return "DOMAIN_LIBRARY_INVALID_INPUT";
    case "redirect-refused":
      return "DOMAIN_LIBRARY_REDIRECT_REFUSED";
    case "upstream-refused":
      return "DOMAIN_LIBRARY_UPSTREAM_REFUSED";
    default:
      return "DOMAIN_LIBRARY_NETWORK_FAILED";
  }
}

async function buildDownloadResult(options: {
  readonly data: JsonValue;
  readonly host: LibraryDownloadHost;
  readonly publicOrigin: string;
}): Promise<McpDownloadResult> {
  const record = parseRecord(options.data);
  if (record === undefined) {
    return { kind: "ok", result: options.data };
  }
  const savedPath = readMcpArgument(record, "path");
  if (savedPath === undefined || savedPath === "") {
    return { kind: "ok", result: options.data };
  }
  const fileUrl =
    (await createDestinationLink({
      publicOrigin: options.publicOrigin,
      rootDir: options.host.env.WORLD_LIBRARY_DOWNLOAD_DIR,
      savedPath,
      signingKey: options.host.env.WORLD_LIBRARY_MCP_KEY,
    })) ?? null;
  const link: McpResourceLink = {
    uri: fileUrl ?? pathToFileURL(savedPath).href,
    name: basename(savedPath),
    mimeType: readDestinationKind(savedPath),
  };
  const baseResult: JsonValue =
    typeof options.data === "object" &&
    options.data !== null &&
    !Array.isArray(options.data)
      ? { ...options.data, file_url: fileUrl }
      : options.data;
  return {
    kind: "ok",
    result: baseResult,
    links: [link],
  };
}

async function buildDownloadArgv(
  request: LibraryDownloadRequest,
): Promise<
  | { readonly ok: true; readonly argv: readonly string[] }
  | { readonly ok: false; readonly message: string }
> {
  const parsedDigest = parseRecordDigest(request.md5);
  if (!parsedDigest.ok) {
    return { ok: false, message: parsedDigest.message };
  }
  const precheck = await inspectDestinationPath(request.out);
  if (precheck.kind === "invalid") {
    return { ok: false, message: precheck.message };
  }
  const argv = ["download", parsedDigest.value.value, "--out", precheck.path];
  if (request.overwrite === true) argv.push("--overwrite");
  if (request.pathIndex !== undefined) {
    if (!Number.isInteger(request.pathIndex) || request.pathIndex < 0) {
      return {
        ok: false,
        message: "Invalid path_index: expected a non-negative integer.",
      };
    }
    argv.push("--path-index", String(request.pathIndex));
  }
  if (request.domainIndex !== undefined) {
    if (!Number.isInteger(request.domainIndex) || request.domainIndex < 0) {
      return {
        ok: false,
        message: "Invalid domain_index: expected a non-negative integer.",
      };
    }
    argv.push("--domain-index", String(request.domainIndex));
  }
  argv.push("--json");
  return { ok: true, argv };
}

async function runPendingDownloadMcp(
  args: object,
  host: LibraryDownloadHost,
): Promise<McpDownloadResult> {
  const unexpected = findUnexpectedKey(args, pendingAllowedKeys);
  if (unexpected !== undefined) {
    return errorResult({
      error: `Unexpected argument: ${unexpected}.`,
      kind: "invalid-input",
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
    });
  }
  const outcome = await readPendingDownload(host);
  if (outcome.kind !== "completed") {
    return errorResult({
      error: outcome.message,
      kind: outcome.kind,
      causeCode: "DOMAIN_LIBRARY_STATE_UNAVAILABLE",
    });
  }
  return {
    kind: "ok",
    result: { unfinished: [...outcome.unfinished] },
  };
}

export function createMcpResult(outcome: McpDownloadResult): JsonValue {
  const content: JsonValue[] = [
    { type: "text", text: JSON.stringify(outcome.result) },
  ];
  if (outcome.kind === "ok" && outcome.links !== undefined) {
    for (const link of outcome.links) {
      content.push({
        type: "resource_link",
        uri: link.uri,
        name: link.name,
        mimeType: link.mimeType,
      });
    }
  }
  return {
    content,
    structuredContent: outcome.result,
    isError: outcome.kind === "error",
  };
}

function readRequiredMd5(
  args: object,
  allowed: ReadonlySet<string>,
):
  | { readonly ok: true; readonly md5: string }
  | { readonly ok: false; readonly failure: McpDownloadResult } {
  const unexpected = findUnexpectedKey(args, allowed);
  if (unexpected !== undefined) {
    return {
      ok: false,
      failure: errorResult({
        error: `Unexpected argument: ${unexpected}.`,
        kind: "invalid-input",
        causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      }),
    };
  }
  const md5 = readMcpArgument(args, "md5");
  if (md5 === undefined) {
    return {
      ok: false,
      failure: errorResult({
        error: "Missing required string argument: md5.",
        kind: "invalid-input",
        causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      }),
    };
  }
  return { ok: true, md5 };
}

async function runResolveDownloadMcp(
  args: object,
  host: LibraryDownloadHost,
): Promise<McpDownloadResult> {
  const parsed = readRequiredMd5(args, resolveAllowedKeys);
  if (!parsed.ok) return parsed.failure;
  const outcome = await resolveFastDownload(
    {
      md5: parsed.md5,
      pathIndex: readMcpIndex(args, "path_index"),
      domainIndex: readMcpIndex(args, "domain_index"),
    },
    {
      env: host.env,
      apiTimeoutMs: host.apiTimeoutMs,
      signal: host.signal,
    },
  );
  if (outcome.kind !== "resolved") {
    return errorResult({
      error: outcome.message,
      kind: outcome.kind,
      causeCode: resolveKindToCause(outcome.kind),
    });
  }
  return {
    kind: "ok",
    result: {
      md5: outcome.digest.value,
      download_url: outcome.downloadLink.value,
      account_fast_download_info: outcome.accountFastDownloadInfo,
    },
  };
}

async function runLibraryDownloadMcp(
  args: object,
  host: LibraryDownloadHost,
  publicOrigin: string,
): Promise<McpDownloadResult> {
  const parsed = readRequiredMd5(args, downloadAllowedKeys);
  if (!parsed.ok) return parsed.failure;
  const out = readMcpArgument(args, "out");
  if (out === undefined) {
    return errorResult({
      error: "Missing required string argument: out.",
      kind: "invalid-input",
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
    });
  }
  if (host.signal?.aborted) {
    return errorResult({
      error: "Download request was cancelled.",
      kind: "failed",
      causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
    });
  }
  const confined = await createDestinationFolder({
    rootDir: host.env.WORLD_LIBRARY_DOWNLOAD_DIR,
    requestedOut: out,
  });
  if (confined.kind !== "ok") {
    return errorResult({
      error: confined.message,
      kind: confined.kind,
      causeCode: resolveKindToCause(confined.kind),
    });
  }
  if (optionalBoolean(args, "overwrite") !== true) {
    const saved = await readDestinationLibraryFile(confined.path, parsed.md5);
    if (saved !== null) {
      const data = { ...saved, already_saved: true };
      return buildDownloadResult({ data, host, publicOrigin });
    }
  }
  const built = await buildDownloadArgv({
    md5: parsed.md5,
    out: confined.path,
    overwrite: optionalBoolean(args, "overwrite"),
    pathIndex: readMcpIndex(args, "path_index"),
    domainIndex: readMcpIndex(args, "domain_index"),
  });
  if (!built.ok) {
    return errorResult({
      error: built.message,
      kind: "invalid-input",
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
    });
  }
  const state = stateAddon({
    root: resolvePendingDownloadPath(host),
    report: pendingIdentity,
  });
  const contract = contractFor({
    cli: cliName,
    commands: [
      createPendingDownload(state),
      createLibraryDownload(host, state),
    ],
    causes: libraryCauses,
    state: state.descriptor,
    installedAddons: ["state"],
  });
  const execute = runInProcess(contract, {
    emergencyRecord: state.emergencyRecord,
  });
  const ran = await execute(built.argv);
  if (ran.kind !== "envelope") {
    return errorResult({
      error: `Download did not complete (${ran.kind}).`,
      kind: "failed",
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE",
    });
  }
  const { result, message } = ran.envelope;
  if (result.outcome !== "success") {
    return errorResult({
      error: message,
      kind: "failed",
      causeCode: result.causeCode,
    });
  }
  return buildDownloadResult({
    data: result.data,
    host,
    publicOrigin,
  });
}

export function runMcpDownload(
  call: McpDownloadCall,
): Promise<McpDownloadResult> {
  switch (call.name) {
    case "list_pending_downloads":
      return runPendingDownloadMcp(call.args, call.host);
    case "resolve_fast_download":
      return runResolveDownloadMcp(call.args, call.host);
    case "download_library_file":
      return runLibraryDownloadMcp(call.args, call.host, call.publicOrigin);
    default: {
      const unhandled: never = call.name;
      return unhandled;
    }
  }
}
