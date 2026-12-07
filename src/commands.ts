import { homedir } from "node:os";
import { join } from "node:path";
import type { JsonValue } from "agent-cli-kernel";
import { changing, command, commonCauses, contractFor } from "agent-cli-kernel";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { xdgBaseFolder } from "agent-cli-kernel/xdg-base";
import { createCatalogSearch } from "./catalog-search.ts";
import type { CatalogSourceHosts } from "./catalog-sources.ts";
import {
  type Milliseconds,
  parseMembershipKey,
  resolveFastDownload,
} from "./fast-download.ts";
import {
  downloadStations,
  fastDownloadCause,
  libraryCauses,
  libraryRequestArguments,
  libraryRequestOptions,
  pendingStations,
  resolveStations,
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
const statusIdentity = "the-world-library.status";
const pendingIdentity = "the-world-library.pending";
const resolveIdentity = "the-world-library.resolve";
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

type LibraryCliHost = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stateRoot?: string | undefined;
  readonly apiTimeoutMs?: Milliseconds | undefined;
  readonly downloadTimeoutMs?: Milliseconds | undefined;
  readonly searchTimeoutMs?: Milliseconds | undefined;
  readonly searchOrigins?: Partial<CatalogSourceHosts> | undefined;
  readonly enrichmentConcurrency?: number | undefined;
  readonly maxSearchBytes?: number | undefined;
  readonly maxMetadataBytes?: number | undefined;
};

type SharedRequestInput = {
  readonly md5: string;
  readonly "--base-url"?: string | undefined;
  readonly "--path-index"?: number | undefined;
  readonly "--domain-index"?: number | undefined;
};

function resolveFromRequestInput(options: {
  readonly input: SharedRequestInput;
  readonly host: LibraryCliHost;
  readonly signal: AbortSignal;
}) {
  return resolveFastDownload(
    {
      md5: options.input.md5,
      baseUrl: options.input["--base-url"],
      pathIndex: options.input["--path-index"],
      domainIndex: options.input["--domain-index"],
    },
    {
      env: options.host.env,
      apiTimeoutMs: options.host.apiTimeoutMs,
      signal: options.signal,
    },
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

function commitOutcomeCause(
  outcome: Awaited<ReturnType<ReturnType<typeof stateAddon>["transaction"]>>,
) {
  if (outcome.kind === "held-lock") return "DOMAIN_LIBRARY_DOWNLOAD_HELD";
  if (outcome.kind === "unresolved-case") {
    return "DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED";
  }
  return "DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE";
}

function resolveStateRoot(host: LibraryCliHost): string {
  const explicit =
    host.stateRoot?.trim() || host.env.WORLD_LIBRARY_STATE_DIR?.trim();
  if (explicit) return explicit;
  return join(
    xdgBaseFolder(host.env, "state") ?? join(homedir(), ".local", "state"),
    cliName,
  );
}

function buildStatusCommand() {
  return command({
    identity: statusIdentity,
    route: ["status"],
    summary: "Report that this command-line tool runs.",
    input: noInput,
    capabilities: {},
    run: (_input, context) =>
      context.result(
        { commandIdentity: statusIdentity, causeCode: unchangedSuccess },
        {
          message: "The command-line tool runs.",
          data: { ready: true },
          effects: noEffects,
        },
      ),
  });
}

function buildPendingCommand(state: ReturnType<typeof stateAddon>) {
  return command({
    identity: pendingIdentity,
    route: ["pending"],
    summary: "List unfinished library file downloads recorded in local state.",
    input: noInput,
    capabilities: {},
    stations: pendingStations(),
    run: async (_input, context) => {
      const report = state.report();
      if (!report.ok && report.reason !== "missing") {
        return context.result(
          {
            commandIdentity: pendingIdentity,
            causeCode: "DOMAIN_LIBRARY_STATE_UNAVAILABLE",
          },
          {
            message: `Local download state could not be read (${report.reason}).`,
            data: null,
            effects: noEffects,
          },
        );
      }
      const unfinished: JsonValue[] = [];
      if (report.ok) {
        for (const entry of report.unfinished) {
          unfinished.push(await readPendingEntry(state, entry));
        }
      }
      return context.result(
        { commandIdentity: pendingIdentity, causeCode: unchangedSuccess },
        {
          message:
            unfinished.length === 0
              ? "No unfinished downloads."
              : `${String(unfinished.length)} unfinished download(s).`,
          data: { unfinished },
          effects: noEffects,
        },
      );
    },
  });
}

function buildResolveCommand(host: LibraryCliHost) {
  return command({
    identity: resolveIdentity,
    route: ["resolve"],
    summary:
      "Resolve a fast-download link and account quota for a record digest.",
    input: {
      arguments: [...libraryRequestArguments],
      options: [...libraryRequestOptions],
      constraints: [],
      deadlineSupported: true,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    stations: resolveStations(),
    run: async (input, context) => {
      const resolved = await resolveFromRequestInput({
        input,
        host,
        signal: context.signal,
      });
      if (resolved.kind !== "resolved") {
        return context.result(
          {
            commandIdentity: resolveIdentity,
            causeCode: fastDownloadCause(resolved),
          },
          {
            message: resolved.message,
            data: null,
            effects: noEffects,
          },
        );
      }
      return context.result(
        { commandIdentity: resolveIdentity, causeCode: unchangedSuccess },
        {
          message: `Resolved fast-download link for ${resolved.digest.value}.`,
          data: {
            md5: resolved.digest.value,
            download_url: resolved.downloadLink.value,
            account_fast_download_info: resolved.accountFastDownloadInfo,
          },
          effects: noEffects,
        },
      );
    },
  });
}

function buildDownloadCommand(
  host: LibraryCliHost,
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

      const resolved = await resolveFromRequestInput({
        input,
        host,
        signal: context.signal,
      });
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
      const staged = await stageLibraryFile({
        downloadLink: resolved.downloadLink,
        expectedDigest: resolved.digest,
        outPath: input["--out"],
        conflictPolicy,
        membershipKey: parsedKey.ok ? parsedKey.value : undefined,
        downloadTimeoutMs: host.downloadTimeoutMs,
        signal: context.signal,
      });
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

export function createLibraryCli(host: LibraryCliHost) {
  const state = stateAddon({
    root: resolveStateRoot(host),
    report: pendingIdentity,
  });
  const commandList = [
    buildStatusCommand(),
    buildPendingCommand(state),
    createCatalogSearch({
      env: host.env,
      origins: host.searchOrigins,
      searchTimeoutMs: host.searchTimeoutMs,
      enrichmentConcurrency: host.enrichmentConcurrency,
      maxSearchBytes: host.maxSearchBytes,
      maxMetadataBytes: host.maxMetadataBytes,
    }),
    buildResolveCommand(host),
    buildDownloadCommand(host, state),
  ] as const;
  const contract = contractFor({
    cli: cliName,
    commands: commandList,
    causes: libraryCauses,
    state: state.descriptor,
    installedAddons: ["state"],
  });
  return {
    commands: commandList,
    contract,
    setup: { emergencyRecord: state.emergencyRecord },
  };
}

const defaultCli = createLibraryCli({ env: process.env });

export const commands = defaultCli.commands;
