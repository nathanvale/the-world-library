import { homedir } from "node:os";
import { join } from "node:path";
import type { JsonValue } from "agent-cli-kernel";
import { changing, command, commonCauses } from "agent-cli-kernel";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { xdgBaseFolder } from "agent-cli-kernel/xdg-base";
import {
  type Milliseconds,
  parseMembershipKey,
  resolveFastDownload,
} from "./fast-download.ts";
import {
  downloadStations,
  fastDownloadCause,
  libraryRequestArguments,
  libraryRequestOptions,
  pendingStations,
  stageCause,
} from "./library-causes.ts";
import {
  commitLibraryFile,
  discardLibraryFile,
  inspectDestinationPath,
  readLibraryFileDigest,
  stageLibraryFile,
} from "./library-file.ts";

const cliName = "the-world-library";
const pendingIdentity = "the-world-library.pending";
const downloadIdentity = "the-world-library.download";

const unchangedSuccess =
  "SUCCESS_UNCHANGED" as const satisfies keyof typeof commonCauses;
const completedSuccess =
  "SUCCESS_COMPLETED" as const satisfies keyof typeof commonCauses;

const noInput = {
  arguments: [],
  options: [],
  constraints: [],
  deadlineSupported: false,
  additionalArguments: false,
  additionalOptions: false,
} as const;

const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export type LibraryDownloadHost = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stateRoot?: string | undefined;
  readonly apiTimeoutMs?: Milliseconds | undefined;
  readonly downloadTimeoutMs?: Milliseconds | undefined;
  readonly signal?: AbortSignal | undefined;
};

type PendingDownloadReadResult =
  | { readonly kind: "completed"; readonly unfinished: readonly JsonValue[] }
  | { readonly kind: "state-unavailable"; readonly message: string };

export function resolvePendingDownloadPath(host: LibraryDownloadHost): string {
  const explicit =
    host.stateRoot?.trim() || host.env.WORLD_LIBRARY_STATE_DIR?.trim();
  if (explicit) return explicit;
  return join(
    xdgBaseFolder(host.env, "state") ?? join(homedir(), ".local", "state"),
    cliName,
  );
}

async function readPendingEntry(
  state: ReturnType<typeof stateAddon>,
  entry: {
    readonly operationId: string;
    readonly commandIdentity: string;
    readonly effects: readonly string[];
  },
): Promise<JsonValue> {
  const record = await state.history(entry.operationId);
  const rawKey = record.ok
    ? record.history.scope.resources.find(
        (item) => item.resource === "destination",
      )?.keys[0]
    : undefined;
  const destination =
    rawKey === undefined
      ? null
      : rawKey.startsWith("key:")
        ? rawKey.slice(4)
        : rawKey;
  return {
    operationId: entry.operationId,
    commandIdentity: entry.commandIdentity,
    destination,
    effects: [...entry.effects],
  };
}

async function collectPendingDownloads(
  state: ReturnType<typeof stateAddon>,
): Promise<PendingDownloadReadResult> {
  const report = state.report();
  if (!report.ok && report.reason !== "missing") {
    return {
      kind: "state-unavailable",
      message: `Local download state could not be read (${report.reason}).`,
    };
  }
  const unfinished: JsonValue[] = [];
  if (report.ok) {
    for (const entry of report.unfinished) {
      unfinished.push(await readPendingEntry(state, entry));
    }
  }
  return { kind: "completed", unfinished };
}

async function retryOnceAfterDroppedConnection<
  Outcome extends { readonly kind: string },
>(signal: AbortSignal, attempt: () => Promise<Outcome>): Promise<Outcome> {
  const first = await attempt();
  if (first.kind !== "network-failed" || signal.aborted) return first;
  return attempt();
}

function combinedSignal(
  primary: AbortSignal,
  secondary: AbortSignal | undefined,
): AbortSignal {
  return secondary === undefined
    ? primary
    : AbortSignal.any([primary, secondary]);
}

function commitOutcomeCause(
  outcome: Awaited<ReturnType<ReturnType<typeof stateAddon>["transaction"]>>,
) {
  if (outcome.kind === "held-lock") return "DOMAIN_LIBRARY_DOWNLOAD_HELD";
  if (outcome.kind === "unresolved-case") {
    return "DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED";
  }
  return "DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE";
}

export function createPendingDownload(state: ReturnType<typeof stateAddon>) {
  return command({
    identity: pendingIdentity,
    route: ["pending"],
    summary: "List unfinished library file downloads recorded in local state.",
    input: noInput,
    capabilities: {},
    stations: pendingStations(),
    run: async (_input, context) => {
      const outcome = await collectPendingDownloads(state);
      if (outcome.kind !== "completed") {
        return context.result(
          {
            commandIdentity: pendingIdentity,
            causeCode: "DOMAIN_LIBRARY_STATE_UNAVAILABLE",
          },
          {
            message: outcome.message,
            data: null,
            effects: noEffects,
          },
        );
      }
      return context.result(
        { commandIdentity: pendingIdentity, causeCode: unchangedSuccess },
        {
          message:
            outcome.unfinished.length === 0
              ? "No unfinished downloads."
              : `${String(outcome.unfinished.length)} unfinished download(s).`,
          data: { unfinished: [...outcome.unfinished] },
          effects: noEffects,
        },
      );
    },
  });
}

export function createLibraryDownload(
  host: LibraryDownloadHost,
  state: ReturnType<typeof stateAddon>,
) {
  return changing({
    identity: downloadIdentity,
    route: ["download"],
    summary:
      "Resolve a fast-download link, download the library file, verify its MD5, and save it atomically.",
    input: {
      arguments: [...libraryRequestArguments],
      options: [
        ...libraryRequestOptions,
        {
          name: "--out",
          aliases: [],
          summary: "Destination file path or existing directory.",
          required: true,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 4096,
            choices: null,
            pattern: null,
          },
        },
        {
          name: "--overwrite",
          aliases: [],
          summary: "Replace the destination file if it already exists.",
          required: false,
          repeatable: false,
          value: null,
        },
      ],
      constraints: [],
      deadlineSupported: true,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    effectClass: "repository-local",
    effects: ["library-file.write"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_LIBRARY_DOWNLOAD_HELD",
    unresolvedCaseCause: "DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED",
    stations: downloadStations(),
    run: async (input, context) => {
      const conflictPolicy =
        input["--overwrite"] === true
          ? ("overwrite" as const)
          : ("refuse" as const);
      const precheck = await inspectDestinationPath(input["--out"]);
      if (precheck.kind === "invalid") {
        return context.result(
          {
            commandIdentity: downloadIdentity,
            causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
          },
          { message: precheck.message, data: null, effects: noEffects },
        );
      }
      if (precheck.kind === "existing-file" && conflictPolicy === "refuse") {
        return context.result(
          {
            commandIdentity: downloadIdentity,
            causeCode: "DOMAIN_LIBRARY_DESTINATION_EXISTS",
          },
          {
            message: `Destination path already exists: ${precheck.path}. Pass --overwrite to replace it.`,
            data: null,
            effects: noEffects,
          },
        );
      }

      const signal = combinedSignal(context.signal, host.signal);
      const resolved = await retryOnceAfterDroppedConnection(signal, () =>
        resolveFastDownload(
          {
            md5: input.md5,
            baseUrl: input["--base-url"],
            pathIndex: input["--path-index"],
            domainIndex: input["--domain-index"],
          },
          {
            env: host.env,
            apiTimeoutMs: host.apiTimeoutMs,
            signal,
          },
        ),
      );
      if (resolved.kind !== "resolved") {
        return context.result(
          {
            commandIdentity: downloadIdentity,
            causeCode: fastDownloadCause(resolved),
          },
          { message: resolved.message, data: null, effects: noEffects },
        );
      }

      const parsedKey = parseMembershipKey(host.env.WORLD_LIBRARY_API_KEY);
      const staged = await retryOnceAfterDroppedConnection(signal, () =>
        stageLibraryFile({
          downloadLink: resolved.downloadLink,
          expectedDigest: resolved.digest,
          outPath: input["--out"],
          conflictPolicy,
          membershipKey: parsedKey.ok ? parsedKey.value : undefined,
          downloadTimeoutMs: host.downloadTimeoutMs,
          signal,
        }),
      );
      if (staged.kind !== "staged") {
        return context.result(
          { commandIdentity: downloadIdentity, causeCode: stageCause(staged) },
          { message: staged.message, data: null, effects: noEffects },
        );
      }

      let outcome: Awaited<ReturnType<typeof state.transaction>>;
      try {
        outcome = await state.transaction(
          context.state,
          {
            command: downloadIdentity,
            scope: {
              resources: [
                { resource: "destination", key: staged.destinationPath },
              ],
            },
            facts: {
              destination: staged.destinationPath,
              md5: staged.digest.value,
            },
          },
          async (transaction) => {
            await transaction.record(
              "library-file.write",
              async () => {
                await commitLibraryFile({
                  tempPath: staged.tempPath,
                  destinationPath: staged.destinationPath,
                  conflictPolicy,
                });
              },
              async () => {
                const onDiskDigest = await readLibraryFileDigest(
                  staged.destinationPath,
                );
                return onDiskDigest === staged.digest.value;
              },
            );
          },
        );
      } finally {
        await discardLibraryFile(staged.tempPath);
      }

      if (outcome.kind !== "ran") {
        return context.result(
          {
            commandIdentity: downloadIdentity,
            causeCode: commitOutcomeCause(outcome),
          },
          {
            message: `Download did not start for ${staged.destinationPath}: ${outcome.kind}.`,
            data: null,
            effects: noEffects,
          },
        );
      }
      if (outcome.proof.transactionState === "unchanged") {
        return context.result(
          {
            commandIdentity: downloadIdentity,
            causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE",
          },
          {
            message: `Download did not write ${staged.destinationPath}.`,
            data: null,
            effects: noEffects,
          },
        );
      }
      if (outcome.proof.transactionState !== "completed") {
        return context.result(
          {
            commandIdentity: downloadIdentity,
            causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED",
          },
          {
            message: `Download could not confirm ${staged.destinationPath} on disk.`,
            data: null,
            transaction: outcome.proof,
          },
        );
      }
      return context.result(
        { commandIdentity: downloadIdentity, causeCode: completedSuccess },
        {
          message: `Downloaded ${staged.digest.value} to ${staged.destinationPath} (${String(staged.bytes.value)} bytes).`,
          data: {
            md5: staged.digest.value,
            path: staged.destinationPath,
            bytes: staged.bytes.value,
            download_url: resolved.downloadLink.value,
            account_fast_download_info: resolved.accountFastDownloadInfo,
          },
          transaction: outcome.proof,
        },
      );
    },
  });
}

export function readPendingDownload(
  host: LibraryDownloadHost,
): Promise<PendingDownloadReadResult> {
  const state = stateAddon({
    root: resolvePendingDownloadPath(host),
    report: pendingIdentity,
  });
  return collectPendingDownloads(state);
}
