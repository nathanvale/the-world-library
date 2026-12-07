import type { CauseTable } from "agent-cli-kernel";
import { commonCauses, station } from "agent-cli-kernel";
import type { FastDownloadFailure } from "./fast-download.ts";
import type { StageLibraryFileFailure } from "./library-file.ts";

const pendingIdentity = "the-world-library.pending";
const resolveIdentity = "the-world-library.resolve";
const downloadIdentity = "the-world-library.download";
const searchIdentity = "the-world-library.search";

const unchangedSuccess =
  "SUCCESS_UNCHANGED" as const satisfies keyof typeof commonCauses;
const completedSuccess =
  "SUCCESS_COMPLETED" as const satisfies keyof typeof commonCauses;

const stationWords = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

const refusedDomainRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

const handoffRefusedRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "handoff",
} as const;

const heldRepair =
  "Run pending to inspect the running download, wait for it to finish, then run download again.";
const unresolvedRepair =
  "Run pending to see the unfinished download and operation id, then inspect the destination path by hand. That destination stays blocked until a qualified close exists.";
const unavailableRepair =
  "Check that WORLD_LIBRARY_STATE_DIR is writable, run pending to inspect stored state, then try download again.";
const unconfirmedRepair =
  "Run pending to see the operation id and verify the destination file on disk by hand. That destination stays blocked until a qualified close exists.";

function pendingStep() {
  return {
    kind: "command",
    command: pendingIdentity,
    args: [],
  } as const;
}

const md5Argument = {
  name: "md5",
  summary: "32-character hexadecimal MD5 record digest.",
  required: true,
  value: {
    kind: "string",
    minLength: 1,
    maxLength: 128,
    choices: null,
    pattern: null,
  },
} as const;

const nonNegativeInteger = {
  kind: "integer",
  minimum: 0,
  maximum: 2_147_483_647,
} as const;

export const libraryRequestArguments = [md5Argument] as const;

export const libraryRequestOptions = [
  {
    name: "--path-index",
    aliases: [],
    summary: "Optional collection index (integer of 0 or greater).",
    required: false,
    repeatable: false,
    value: nonNegativeInteger,
  },
  {
    name: "--domain-index",
    aliases: [],
    summary: "Optional download server index (integer of 0 or greater).",
    required: false,
    repeatable: false,
    value: nonNegativeInteger,
  },
  {
    name: "--base-url",
    aliases: [],
    summary: "Optional library host URL overriding WORLD_LIBRARY_BASE_URL.",
    required: false,
    repeatable: false,
    value: {
      kind: "string",
      minLength: 1,
      maxLength: 2048,
      choices: null,
      pattern: null,
    },
  },
] as const;

export const libraryCauses = {
  ...commonCauses,
  DOMAIN_LIBRARY_CONFIG_MISSING: refusedDomainRow,
  DOMAIN_LIBRARY_INVALID_INPUT: refusedDomainRow,
  DOMAIN_LIBRARY_REDIRECT_REFUSED: refusedDomainRow,
  DOMAIN_LIBRARY_UPSTREAM_REFUSED: refusedDomainRow,
  DOMAIN_LIBRARY_NETWORK_FAILED: refusedDomainRow,
  DOMAIN_LIBRARY_DESTINATION_EXISTS: refusedDomainRow,
  DOMAIN_LIBRARY_DIGEST_MISMATCH: refusedDomainRow,
  DOMAIN_LIBRARY_STATE_UNAVAILABLE: handoffRefusedRow,
  DOMAIN_LIBRARY_DOWNLOAD_HELD: handoffRefusedRow,
  DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED: handoffRefusedRow,
  DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE: handoffRefusedRow,
  DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED: {
    outcome: "failed",
    transactionState: "unknown",
    failureClass: "domain",
    exitCode: 3,
    retryable: false,
    guidance: "handoff",
  },
} as const satisfies CauseTable;

type FastDownloadCauseCode =
  | "DOMAIN_LIBRARY_CONFIG_MISSING"
  | "DOMAIN_LIBRARY_INVALID_INPUT"
  | "DOMAIN_LIBRARY_REDIRECT_REFUSED"
  | "DOMAIN_LIBRARY_UPSTREAM_REFUSED"
  | "DOMAIN_LIBRARY_NETWORK_FAILED";

type StageCauseCode =
  | "DOMAIN_LIBRARY_DESTINATION_EXISTS"
  | "DOMAIN_LIBRARY_DIGEST_MISMATCH"
  | "DOMAIN_LIBRARY_INVALID_INPUT"
  | "DOMAIN_LIBRARY_UPSTREAM_REFUSED"
  | "DOMAIN_LIBRARY_NETWORK_FAILED";

export function fastDownloadCause(
  failure: FastDownloadFailure,
): FastDownloadCauseCode {
  switch (failure.kind) {
    case "config-missing":
      return "DOMAIN_LIBRARY_CONFIG_MISSING";
    case "invalid-input":
      return "DOMAIN_LIBRARY_INVALID_INPUT";
    case "redirect-refused":
      return "DOMAIN_LIBRARY_REDIRECT_REFUSED";
    case "upstream-refused":
      return "DOMAIN_LIBRARY_UPSTREAM_REFUSED";
    case "network-failed":
      return "DOMAIN_LIBRARY_NETWORK_FAILED";
    default: {
      const unhandled: never = failure;
      return unhandled;
    }
  }
}

export function stageCause(failure: StageLibraryFileFailure): StageCauseCode {
  switch (failure.kind) {
    case "destination-exists":
      return "DOMAIN_LIBRARY_DESTINATION_EXISTS";
    case "digest-mismatch":
      return "DOMAIN_LIBRARY_DIGEST_MISMATCH";
    case "invalid-input":
      return "DOMAIN_LIBRARY_INVALID_INPUT";
    case "upstream-refused":
      return "DOMAIN_LIBRARY_UPSTREAM_REFUSED";
    case "network-failed":
      return "DOMAIN_LIBRARY_NETWORK_FAILED";
    default: {
      const unhandled: never = failure;
      return unhandled;
    }
  }
}

function sharedFastDownloadStations<
  TIdentity extends typeof resolveIdentity | typeof downloadIdentity,
>(commandIdentity: TIdentity) {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_CONFIG_MISSING",
      trigger:
        "WORLD_LIBRARY_BASE_URL (when --base-url is omitted) or WORLD_LIBRARY_API_KEY is missing.",
      repairAction:
        "Set WORLD_LIBRARY_BASE_URL (or pass --base-url) and set WORLD_LIBRARY_API_KEY in the environment.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Set WORLD_LIBRARY_BASE_URL (or pass --base-url) and WORLD_LIBRARY_API_KEY, then rerun.",
        },
      },
      independentObservable: `${commandIdentity}:config-missing`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      trigger:
        "The record digest, library host URL, collection/server index, or destination path is invalid.",
      repairAction:
        "Pass a 32-character hexadecimal MD5, a valid http or https base URL without credentials or query parameters, and an accessible destination path.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Fix the invalid argument or option and rerun the command.",
        },
      },
      independentObservable: `${commandIdentity}:invalid-input`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_REDIRECT_REFUSED",
      trigger:
        "The library host responded with an HTTP redirect to the keyed fast-download request.",
      repairAction:
        "Update WORLD_LIBRARY_BASE_URL or --base-url to the canonical host URL that responds without redirecting.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Point WORLD_LIBRARY_BASE_URL or --base-url at the canonical library host URL and rerun.",
        },
      },
      independentObservable: `${commandIdentity}:redirect-refused`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      trigger:
        "The library host or download server refused the request, returned HTTP 204, or returned no valid download_url.",
      repairAction:
        "Inspect the upstream error message, confirm your record digest and membership status, and try a different --path-index or --domain-index if needed.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Check the upstream error, record digest, or membership quota before retrying.",
        },
      },
      independentObservable: `${commandIdentity}:upstream-refused`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
      trigger:
        "The HTTP request or download stream timed out or failed at the transport layer.",
      repairAction:
        "Check network connectivity and host reachability, then decide whether to rerun the command.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Verify network connectivity to the host and rerun manually if appropriate.",
        },
      },
      independentObservable: `${commandIdentity}:network-failed`,
    }),
  ] as const;
}

export function pendingStations() {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: pendingIdentity,
      causeCode: unchangedSuccess,
      trigger: "Unfinished download state was read.",
      repairAction: null,
      guidance: {
        next: {
          kind: "instruction",
          text: "Inspect each unfinished download and verify its destination path before running download again.",
        },
      },
      independentObservable: `${pendingIdentity}:listed`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: pendingIdentity,
      causeCode: "DOMAIN_LIBRARY_STATE_UNAVAILABLE",
      trigger: "The local state folder is unreadable or corrupt.",
      repairAction: unavailableRepair,
      guidance: {
        handoff: {
          owner: "human",
          reason: "The local download state folder could not be read.",
          inspect: [
            {
              kind: "instruction",
              text: "Inspect WORLD_LIBRARY_STATE_DIR permissions and contents.",
            },
          ],
        },
      },
      independentObservable: `${pendingIdentity}:state-unavailable`,
    }),
  ] as const;
}

export function searchStations() {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: searchIdentity,
      causeCode: unchangedSuccess,
      trigger:
        "At least one catalog source answered and results were ranked and returned.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: `${searchIdentity}:completed`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: searchIdentity,
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      trigger: "The search query or limit is invalid.",
      repairAction:
        "Pass a non-empty search query and a --limit integer between 1 and 20.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Fix the search query or --limit and rerun search.",
        },
      },
      independentObservable: `${searchIdentity}:invalid-input`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: searchIdentity,
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      trigger: "Every selected catalog source failed or timed out.",
      repairAction:
        "Check network connectivity or retry with a specific --source.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Inspect the failed catalog sources and retry search.",
        },
      },
      independentObservable: `${searchIdentity}:all-sources-failed`,
    }),
  ] as const;
}

export function resolveStations() {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: resolveIdentity,
      causeCode: unchangedSuccess,
      trigger: "The library host returned a valid fast-download link.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: `${resolveIdentity}:resolved`,
    }),
    ...sharedFastDownloadStations(resolveIdentity),
  ] as const;
}

export function downloadStations() {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: completedSuccess,
      trigger:
        "The library file was downloaded, MD5-verified, and written to the destination path.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: `${downloadIdentity}:completed`,
    }),
    ...sharedFastDownloadStations(downloadIdentity),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: "DOMAIN_LIBRARY_DESTINATION_EXISTS",
      trigger:
        "The destination file already exists and --overwrite was not set.",
      repairAction:
        "Choose a different --out path or pass --overwrite to replace the existing file.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Pass --overwrite or pick a new --out path, then rerun download.",
        },
      },
      independentObservable: `${downloadIdentity}:destination-exists`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: "DOMAIN_LIBRARY_DIGEST_MISMATCH",
      trigger:
        "The downloaded bytes did not match the requested MD5 record digest.",
      repairAction:
        "Retry download with a different --domain-index or verify the requested MD5.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Check the record digest or try another --domain-index; no file was written.",
        },
      },
      independentObservable: `${downloadIdentity}:digest-mismatch`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_HELD",
      trigger: "Another download to this destination path is already running.",
      repairAction: heldRepair,
      guidance: {
        handoff: {
          owner: "human",
          reason: "Another download holds the lock for this destination path.",
          inspect: [pendingStep()],
        },
      },
      independentObservable: `${downloadIdentity}:held`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED",
      trigger:
        "An earlier download to this destination path never reached a confirmed finish.",
      repairAction: unresolvedRepair,
      guidance: {
        handoff: {
          owner: "human",
          reason: "An earlier download to this destination path is unresolved.",
          inspect: [pendingStep()],
        },
      },
      independentObservable: `${downloadIdentity}:unresolved`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNAVAILABLE",
      trigger: "The local state folder cannot record a transaction.",
      repairAction: unavailableRepair,
      guidance: {
        handoff: {
          owner: "human",
          reason: "The local state folder refused the download transaction.",
          inspect: [pendingStep()],
        },
      },
      independentObservable: `${downloadIdentity}:unavailable`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: downloadIdentity,
      causeCode: "DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED",
      trigger:
        "Writing the destination file failed or its on-disk MD5 could not be confirmed.",
      repairAction: unconfirmedRepair,
      guidance: {
        handoff: {
          owner: "human",
          reason:
            "The downloaded file at the destination path is not confirmed.",
          inspect: [pendingStep()],
        },
      },
      independentObservable: `${downloadIdentity}:unconfirmed`,
    }),
  ] as const;
}
