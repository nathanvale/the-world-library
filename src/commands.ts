import { command, commonCauses, contractFor } from "agent-cli-kernel";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { createCatalogRecord, createCatalogSearch } from "./catalog-search.ts";
import { type Milliseconds, resolveFastDownload } from "./fast-download.ts";
import {
  fastDownloadCause,
  libraryCauses,
  libraryRequestArguments,
  libraryRequestOptions,
  resolveStations,
} from "./library-causes.ts";
import {
  createLibraryDownload,
  createPendingDownload,
  resolvePendingDownloadPath,
} from "./pending-download.ts";

const cliName = "the-world-library";
const statusIdentity = "the-world-library.status";
const pendingIdentity = "the-world-library.pending";
const resolveIdentity = "the-world-library.resolve";

const unchangedSuccess =
  "SUCCESS_UNCHANGED" as const satisfies keyof typeof commonCauses;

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
  readonly indexOrigin?: string | undefined;
  readonly indexName?: string | undefined;
  readonly maxIndexResponseBytes?: number | undefined;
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

export function createLibraryCli(host: LibraryCliHost) {
  const state = stateAddon({
    root: resolvePendingDownloadPath(host),
    report: pendingIdentity,
  });
  const indexHost = {
    env: host.env,
    indexOrigin: host.indexOrigin,
    indexName: host.indexName,
    searchTimeoutMs: host.searchTimeoutMs,
    maxResponseBytes: host.maxIndexResponseBytes,
  };
  const commandList = [
    buildStatusCommand(),
    createPendingDownload(state),
    createCatalogSearch(indexHost),
    createCatalogRecord(indexHost),
    buildResolveCommand(host),
    createLibraryDownload(host, state),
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
