import type { JsonValue } from "agent-cli-kernel";

const recordDigestTag: unique symbol = Symbol("RecordDigest");
const membershipKeyTag: unique symbol = Symbol("MembershipKey");
const libraryHostTag: unique symbol = Symbol("LibraryHost");
const fastDownloadLinkTag: unique symbol = Symbol("FastDownloadLink");
const collectionIndexTag: unique symbol = Symbol("CollectionIndex");
const serverIndexTag: unique symbol = Symbol("ServerIndex");
const millisecondsTag: unique symbol = Symbol("Milliseconds");

export type RecordDigest = {
  readonly [recordDigestTag]: true;
  readonly value: string;
};

export type MembershipKey = {
  readonly [membershipKeyTag]: true;
  readonly value: string;
};

type LibraryHost = {
  readonly [libraryHostTag]: true;
  readonly url: URL;
};

export type FastDownloadLink = {
  readonly [fastDownloadLinkTag]: true;
  readonly value: string;
};

type CollectionIndex = {
  readonly [collectionIndexTag]: true;
  readonly value: number;
};

type ServerIndex = {
  readonly [serverIndexTag]: true;
  readonly value: number;
};

export type Milliseconds = {
  readonly [millisecondsTag]: true;
  readonly value: number;
};

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

type FastDownloadRequest = {
  readonly md5: string;
  readonly baseUrl?: string | undefined;
  readonly pathIndex?: number | undefined;
  readonly domainIndex?: number | undefined;
};

type FastDownloadHost = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly apiTimeoutMs?: Milliseconds | undefined;
  readonly signal?: AbortSignal | undefined;
};

type FastDownloadResolved = {
  readonly kind: "resolved";
  readonly digest: RecordDigest;
  readonly downloadLink: FastDownloadLink;
  readonly accountFastDownloadInfo: JsonValue;
};

export type FastDownloadFailure =
  | { readonly kind: "config-missing"; readonly message: string }
  | { readonly kind: "invalid-input"; readonly message: string }
  | { readonly kind: "redirect-refused"; readonly message: string }
  | { readonly kind: "upstream-refused"; readonly message: string }
  | { readonly kind: "network-failed"; readonly message: string };

type FastDownloadResult = FastDownloadResolved | FastDownloadFailure;

const FAST_DOWNLOAD_PATH = "/dyn/api/fast_download.json";
const RECORD_DIGEST_PATTERN = /^[0-9a-fA-F]{32}$/;
const KEY_PARAM_PATTERN = /([?&]key=)[^&#\s"'<>]+/gi;
const MAX_TIMER_MS = 2_147_483_647;
const DEFAULT_API_TIMEOUT: Milliseconds = {
  [millisecondsTag]: true,
  value: 15_000,
};

export function parseMilliseconds(raw: number): ParseResult<Milliseconds> {
  if (!Number.isInteger(raw) || raw < 1 || raw > MAX_TIMER_MS) {
    return {
      ok: false,
      message: `Invalid timeout milliseconds: expected an integer between 1 and ${String(MAX_TIMER_MS)}.`,
    };
  }
  return {
    ok: true,
    value: { [millisecondsTag]: true, value: raw },
  };
}

export function parseRecordDigest(raw: string): ParseResult<RecordDigest> {
  const trimmed = raw.trim();
  if (!RECORD_DIGEST_PATTERN.test(trimmed)) {
    return {
      ok: false,
      message: "Invalid record digest: expected 32 hexadecimal characters.",
    };
  }
  return {
    ok: true,
    value: { [recordDigestTag]: true, value: trimmed.toLowerCase() },
  };
}

export function parseMembershipKey(
  raw: string | undefined,
): ParseResult<MembershipKey> {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed === "") {
    return {
      ok: false,
      message:
        "Membership key is not configured: set WORLD_LIBRARY_API_KEY in the environment.",
    };
  }
  return {
    ok: true,
    value: { [membershipKeyTag]: true, value: trimmed },
  };
}

export function parseLibraryHost(raw: string): ParseResult<LibraryHost> {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return {
      ok: false,
      message: "Invalid library host URL: expected an http or https URL.",
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      message: "Invalid library host URL: expected an http or https URL.",
    };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      message: "Invalid library host URL: protocol must be http or https.",
    };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      message:
        "Invalid library host URL: embedded credentials are not allowed.",
    };
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    return {
      ok: false,
      message:
        "Invalid library host URL: query parameters and fragments are not allowed.",
    };
  }
  return {
    ok: true,
    value: { [libraryHostTag]: true, url: parsed },
  };
}

export function parseCollectionIndex(
  raw: number,
): ParseResult<CollectionIndex> {
  if (!Number.isInteger(raw) || raw < 0) {
    return {
      ok: false,
      message: "Invalid collection index: expected an integer of 0 or greater.",
    };
  }
  return {
    ok: true,
    value: { [collectionIndexTag]: true, value: raw },
  };
}

export function parseServerIndex(raw: number): ParseResult<ServerIndex> {
  if (!Number.isInteger(raw) || raw < 0) {
    return {
      ok: false,
      message: "Invalid server index: expected an integer of 0 or greater.",
    };
  }
  return {
    ok: true,
    value: { [serverIndexTag]: true, value: raw },
  };
}

function parseFastDownloadLink(raw: string): ParseResult<FastDownloadLink> {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        ok: false,
        message:
          "Library host returned a download_url with an unsupported protocol.",
      };
    }
    return {
      ok: true,
      value: { [fastDownloadLinkTag]: true, value: parsed.toString() },
    };
  } catch {
    return {
      ok: false,
      message: "Library host returned an invalid download_url.",
    };
  }
}

export function redactMembershipKey(
  text: string,
  membershipKey?: MembershipKey,
): string {
  let cleaned = text.replace(KEY_PARAM_PATTERN, "$1[REDACTED]");
  if (membershipKey !== undefined) {
    cleaned = cleaned.replaceAll(membershipKey.value, "[REDACTED]");
    const encoded = encodeURIComponent(membershipKey.value);
    if (encoded !== membershipKey.value) {
      cleaned = cleaned.replaceAll(encoded, "[REDACTED]");
    }
  }
  return cleaned;
}

function redactJsonValue(
  value: unknown,
  membershipKey: MembershipKey,
): JsonValue {
  if (value === null) return null;
  if (typeof value === "string") {
    return redactMembershipKey(value, membershipKey);
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item, membershipKey));
  }
  if (typeof value === "object") {
    const out: Record<string, JsonValue> = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      out[entryKey] = redactJsonValue(entryValue, membershipKey);
    }
    return out;
  }
  return null;
}

type ValidatedFastDownloadInput = {
  readonly digest: RecordDigest;
  readonly libraryHost: LibraryHost;
  readonly membershipKey: MembershipKey;
  readonly collectionIndex?: CollectionIndex | undefined;
  readonly serverIndex?: ServerIndex | undefined;
};

type InputValidationResult =
  | { readonly ok: true; readonly value: ValidatedFastDownloadInput }
  | { readonly ok: false; readonly failure: FastDownloadFailure };

function validateRequestInputs(
  request: FastDownloadRequest,
  host: FastDownloadHost,
): InputValidationResult {
  const digest = parseRecordDigest(request.md5);
  if (!digest.ok) {
    return {
      ok: false,
      failure: { kind: "invalid-input", message: digest.message },
    };
  }
  const collectionIndex =
    request.pathIndex === undefined
      ? undefined
      : parseCollectionIndex(request.pathIndex);
  if (collectionIndex !== undefined && !collectionIndex.ok) {
    return {
      ok: false,
      failure: { kind: "invalid-input", message: collectionIndex.message },
    };
  }
  const serverIndex =
    request.domainIndex === undefined
      ? undefined
      : parseServerIndex(request.domainIndex);
  if (serverIndex !== undefined && !serverIndex.ok) {
    return {
      ok: false,
      failure: { kind: "invalid-input", message: serverIndex.message },
    };
  }
  const rawBaseUrl = request.baseUrl ?? host.env.WORLD_LIBRARY_BASE_URL;
  if (rawBaseUrl === undefined || rawBaseUrl.trim() === "") {
    return {
      ok: false,
      failure: {
        kind: "config-missing",
        message:
          "Library host is not configured: set WORLD_LIBRARY_BASE_URL or pass --base-url.",
      },
    };
  }
  const libraryHost = parseLibraryHost(rawBaseUrl);
  if (!libraryHost.ok) {
    return {
      ok: false,
      failure: { kind: "invalid-input", message: libraryHost.message },
    };
  }
  const membershipKey = parseMembershipKey(host.env.WORLD_LIBRARY_API_KEY);
  if (!membershipKey.ok) {
    return {
      ok: false,
      failure: { kind: "config-missing", message: membershipKey.message },
    };
  }
  return {
    ok: true,
    value: {
      digest: digest.value,
      libraryHost: libraryHost.value,
      membershipKey: membershipKey.value,
      collectionIndex: collectionIndex?.value,
      serverIndex: serverIndex?.value,
    },
  };
}

function buildFastDownloadUrl(input: ValidatedFastDownloadInput): URL {
  const basePath = input.libraryHost.url.pathname.endsWith("/")
    ? input.libraryHost.url.pathname.slice(0, -1)
    : input.libraryHost.url.pathname;
  const endpoint = new URL(input.libraryHost.url.origin);
  endpoint.pathname = `${basePath}${FAST_DOWNLOAD_PATH}`;
  endpoint.searchParams.set("md5", input.digest.value);
  endpoint.searchParams.set("key", input.membershipKey.value);
  if (input.collectionIndex !== undefined) {
    endpoint.searchParams.set(
      "path_index",
      String(input.collectionIndex.value),
    );
  }
  if (input.serverIndex !== undefined) {
    endpoint.searchParams.set("domain_index", String(input.serverIndex.value));
  }
  return endpoint;
}

export function requestSignal(options: {
  readonly timeout: Milliseconds;
  readonly outerSignal: AbortSignal | undefined;
}): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(options.timeout.value);
  if (options.outerSignal === undefined) return timeoutSignal;
  return AbortSignal.any([options.outerSignal, timeoutSignal]);
}

function ownProperty(target: object, key: string): unknown {
  return Object.hasOwn(target, key) ? Reflect.get(target, key) : undefined;
}

function describeFetchError(
  error: unknown,
  membershipKey: MembershipKey,
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "request failed";
  return redactMembershipKey(raw, membershipKey);
}

function classifyUpstreamPayload(options: {
  readonly status: number;
  readonly body: unknown;
  readonly digest: RecordDigest;
  readonly membershipKey: MembershipKey;
}): FastDownloadResult {
  const { status, body, digest, membershipKey } = options;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      kind: "upstream-refused",
      message: `Library host returned HTTP ${String(status)} with a non-object JSON payload.`,
    };
  }
  const rawUrl = ownProperty(body, "download_url");
  const rawError = ownProperty(body, "error");
  const rawQuota = ownProperty(body, "account_fast_download_info");
  if (status === 200 && typeof rawUrl === "string" && rawUrl.trim() !== "") {
    const redactedRawUrl = redactMembershipKey(rawUrl, membershipKey);
    const parsedLink = parseFastDownloadLink(redactedRawUrl);
    if (!parsedLink.ok) {
      return {
        kind: "upstream-refused",
        message: redactMembershipKey(parsedLink.message, membershipKey),
      };
    }
    return {
      kind: "resolved",
      digest,
      downloadLink: parsedLink.value,
      accountFastDownloadInfo:
        rawQuota === undefined
          ? null
          : redactJsonValue(rawQuota, membershipKey),
    };
  }
  const detail =
    typeof rawError === "string" && rawError.trim() !== ""
      ? redactMembershipKey(rawError.trim(), membershipKey)
      : "No download_url was returned.";
  return {
    kind: "upstream-refused",
    message: `Library host refused fast-download request (HTTP ${String(status)}): ${detail}`,
  };
}

export async function resolveFastDownload(
  request: FastDownloadRequest,
  host: FastDownloadHost,
): Promise<FastDownloadResult> {
  const checked = validateRequestInputs(request, host);
  if (!checked.ok) return checked.failure;

  const endpoint = buildFastDownloadUrl(checked.value);
  const timeout = host.apiTimeoutMs ?? DEFAULT_API_TIMEOUT;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      redirect: "manual",
      signal: requestSignal({ timeout, outerSignal: host.signal }),
    });
  } catch (error) {
    return {
      kind: "network-failed",
      message: `Fast-download request failed: ${describeFetchError(error, checked.value.membershipKey)}`,
    };
  }

  if (response.status >= 300 && response.status < 400) {
    return {
      kind: "redirect-refused",
      message: `Library host returned HTTP ${String(response.status)} redirect; redirects are refused on keyed requests to prevent membership key leakage.`,
    };
  }

  if (response.status === 204) {
    return {
      kind: "upstream-refused",
      message:
        "Library host returned HTTP 204 with no body; no download_url was provided.",
    };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      kind: "upstream-refused",
      message: `Library host returned HTTP ${String(response.status)} with invalid JSON.`,
    };
  }

  return classifyUpstreamPayload({
    status: response.status,
    body,
    digest: checked.value.digest,
    membershipKey: checked.value.membershipKey,
  });
}
