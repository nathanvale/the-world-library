import {
  type CatalogRecord,
  catalogSearchResultNames,
  parseSearchResult,
  readLimitBytes,
} from "./catalog-record.ts";
import { type Milliseconds, parseMilliseconds } from "./fast-download.ts";

const searchQueryTag: unique symbol = Symbol("SearchQuery");
const searchLimitTag: unique symbol = Symbol("SearchLimit");
const searchOffsetTag: unique symbol = Symbol("SearchOffset");
const catalogRecordIdTag: unique symbol = Symbol("CatalogRecordId");
const catalogIndexOriginTag: unique symbol = Symbol("CatalogIndexOrigin");

type SearchQuery = {
  readonly [searchQueryTag]: true;
  readonly value: string;
};

type SearchLimit = {
  readonly [searchLimitTag]: true;
  readonly value: number;
};

type SearchOffset = {
  readonly [searchOffsetTag]: true;
  readonly value: number;
};

type CatalogRecordId = {
  readonly [catalogRecordIdTag]: true;
  readonly value: string;
};

type CatalogIndexOrigin = {
  readonly [catalogIndexOriginTag]: true;
  readonly value: string;
};

type CatalogIndexSearchRequest = {
  readonly query: string;
  readonly language?: string | undefined;
  readonly extension?: string | undefined;
  readonly contentType?: string | undefined;
  readonly yearFrom?: number | undefined;
  readonly yearTo?: number | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
  readonly indexUrl?: string | undefined;
};

export type CatalogIndexHost = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly indexOrigin?: string | undefined;
  readonly indexName?: string | undefined;
  readonly searchTimeoutMs?: Milliseconds | undefined;
  readonly maxResponseBytes?: number | undefined;
  readonly signal?: AbortSignal | undefined;
};

type CatalogIndexSearchResult =
  | {
      readonly kind: "completed";
      readonly query: SearchQuery;
      readonly total: number;
      readonly totalRelation: "eq" | "gte";
      readonly tookMs: number;
      readonly limit: SearchLimit;
      readonly offset: SearchOffset;
      readonly records: readonly CatalogRecord[];
    }
  | { readonly kind: "invalid-input"; readonly message: string }
  | { readonly kind: "upstream-refused"; readonly message: string }
  | { readonly kind: "network-failed"; readonly message: string };

type CatalogIndexRecordResult =
  | { readonly kind: "found"; readonly record: CatalogRecord }
  | { readonly kind: "not-found"; readonly id: CatalogRecordId }
  | { readonly kind: "invalid-input"; readonly message: string }
  | { readonly kind: "upstream-refused"; readonly message: string }
  | { readonly kind: "network-failed"; readonly message: string };

type IndexTarget = {
  readonly origin: CatalogIndexOrigin;
  readonly indexName: string;
  readonly timeout: Milliseconds;
  readonly maxBytes: number;
};

const MAX_QUERY_LENGTH = 512;
const DEFAULT_SEARCH_LIMIT = 10;
const MAX_SEARCH_LIMIT = 50;
const MAX_SEARCH_OFFSET = 10_000;
const MAX_RECORD_ID_LENGTH = 256;
const DEFAULT_INDEX_ORIGIN = "http://127.0.0.1:9200";
const DEFAULT_INDEX_NAME = "aarecords__*";
const DEFAULT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const INDEX_NAME_PATTERN = /^[A-Za-z0-9_.*,+-]+$/;
const SEARCH_TOTAL_HITS_CAP = 1000;

function defaultSearchTimeout(): Milliseconds {
  const parsed = parseMilliseconds(10_000);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

const DEFAULT_SEARCH_TIMEOUT = defaultSearchTimeout();

function parseSearchQuery(
  raw: string,
):
  | { readonly ok: true; readonly value: SearchQuery }
  | { readonly ok: false; readonly message: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return {
      ok: false,
      message: "Invalid search query: expected a non-empty query string.",
    };
  }
  if (trimmed.length > MAX_QUERY_LENGTH) {
    return {
      ok: false,
      message: `Invalid search query: maximum length is ${String(MAX_QUERY_LENGTH)} characters.`,
    };
  }
  return { ok: true, value: { [searchQueryTag]: true, value: trimmed } };
}

function parseSearchLimit(
  raw: number | undefined,
):
  | { readonly ok: true; readonly value: SearchLimit }
  | { readonly ok: false; readonly message: string } {
  const value = raw ?? DEFAULT_SEARCH_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_SEARCH_LIMIT) {
    return {
      ok: false,
      message: `Invalid search limit: expected an integer between 1 and ${String(MAX_SEARCH_LIMIT)}.`,
    };
  }
  return { ok: true, value: { [searchLimitTag]: true, value } };
}

function parseSearchOffset(
  raw: number | undefined,
):
  | { readonly ok: true; readonly value: SearchOffset }
  | { readonly ok: false; readonly message: string } {
  const value = raw ?? 0;
  if (!Number.isInteger(value) || value < 0 || value > MAX_SEARCH_OFFSET) {
    return {
      ok: false,
      message: `Invalid search offset: expected an integer between 0 and ${String(MAX_SEARCH_OFFSET)}.`,
    };
  }
  return { ok: true, value: { [searchOffsetTag]: true, value } };
}

function parseCatalogRecordId(
  raw: string,
):
  | { readonly ok: true; readonly value: CatalogRecordId }
  | { readonly ok: false; readonly message: string } {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed.length > MAX_RECORD_ID_LENGTH ||
    /\s/.test(trimmed)
  ) {
    return {
      ok: false,
      message:
        "Invalid catalog record identifier: expected a non-empty identifier without whitespace.",
    };
  }
  return { ok: true, value: { [catalogRecordIdTag]: true, value: trimmed } };
}

function parseCatalogIndexOrigin(
  raw: string | undefined,
):
  | { readonly ok: true; readonly value: CatalogIndexOrigin }
  | { readonly ok: false; readonly message: string } {
  const candidate = raw?.trim() || DEFAULT_INDEX_ORIGIN;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, message: `Invalid catalog index URL: ${candidate}.` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      message: "Invalid catalog index URL: expected http:// or https://.",
    };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      message: "Invalid catalog index URL: embedded credentials are refused.",
    };
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    return {
      ok: false,
      message:
        "Invalid catalog index URL: query parameters and fragments are refused.",
    };
  }
  return {
    ok: true,
    value: {
      [catalogIndexOriginTag]: true,
      value: parsed.href.replace(/\/+$/, ""),
    },
  };
}

function resolveIndexTarget(
  overrideUrl: string | undefined,
  host: CatalogIndexHost,
):
  | { readonly ok: true; readonly value: IndexTarget }
  | { readonly ok: false; readonly message: string } {
  const origin = parseCatalogIndexOrigin(
    overrideUrl ?? host.indexOrigin ?? host.env.WORLD_LIBRARY_INDEX_URL,
  );
  if (!origin.ok) return origin;
  const indexName =
    host.indexName?.trim() ||
    host.env.WORLD_LIBRARY_INDEX_NAME?.trim() ||
    DEFAULT_INDEX_NAME;
  if (!INDEX_NAME_PATTERN.test(indexName)) {
    return { ok: false, message: `Invalid catalog index name: ${indexName}.` };
  }
  return {
    ok: true,
    value: {
      origin: origin.value,
      indexName,
      timeout: host.searchTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT,
      maxBytes: host.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
    },
  };
}

function normalizeLanguageFilter(raw: string): string {
  const trimmed = raw.trim();
  const dash = trimmed.indexOf("-");
  if (dash < 0) return trimmed.toLowerCase();
  return `${trimmed.slice(0, dash).toLowerCase()}${trimmed.slice(dash)}`;
}

function buildFilters(request: CatalogIndexSearchRequest): object[] {
  const filters: object[] = [];
  const language =
    request.language === undefined
      ? ""
      : normalizeLanguageFilter(request.language);
  if (language) {
    filters.push({
      term: { "search_only_fields.search_most_likely_language_code": language },
    });
  }
  const extension = request.extension?.trim().toLowerCase();
  if (extension) {
    filters.push({
      term: { "search_only_fields.search_extension": extension },
    });
  }
  const contentType = request.contentType?.trim().toLowerCase();
  if (contentType) {
    filters.push({
      term: { "search_only_fields.search_content_type": contentType },
    });
  }
  if (request.yearFrom !== undefined || request.yearTo !== undefined) {
    const range: Record<string, string> = {};
    if (request.yearFrom !== undefined) range.gte = String(request.yearFrom);
    if (request.yearTo !== undefined) range.lte = String(request.yearTo);
    filters.push({ range: { "search_only_fields.search_year": range } });
  }
  return filters;
}

function buildSearchPayload(
  query: SearchQuery,
  limit: SearchLimit,
  offset: SearchOffset,
  request: CatalogIndexSearchRequest,
): object {
  return {
    from: offset.value,
    size: limit.value,
    track_total_hits: SEARCH_TOTAL_HITS_CAP,
    _source: [...catalogSearchResultNames],
    query: {
      bool: {
        must: [
          {
            multi_match: {
              query: query.value,
              type: "cross_fields",
              fields: [
                "search_only_fields.search_title^4",
                "search_only_fields.search_author^3",
                "search_only_fields.search_isbn13^5",
                "search_only_fields.search_doi^5",
                "search_only_fields.search_publisher^1.5",
                "search_only_fields.search_text",
              ],
            },
          },
        ],
        filter: buildFilters(request),
      },
    },
  };
}

async function postIndexSearch(
  target: IndexTarget,
  payload: object,
  signal: AbortSignal | undefined,
): Promise<
  | { readonly ok: true; readonly body: unknown }
  | {
      readonly ok: false;
      readonly kind: "upstream-refused" | "network-failed";
      readonly message: string;
    }
> {
  if (signal?.aborted) {
    return {
      ok: false,
      kind: "network-failed",
      message: "Catalog index request aborted.",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error("Catalog index request timed out."));
  }, target.timeout.value);
  const onAbort = () => {
    controller.abort(signal?.reason);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await fetch(
      `${target.origin.value}/${encodeURIComponent(target.indexName)}/_search`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: controller.signal,
      },
    );
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      return {
        ok: false,
        kind: "upstream-refused",
        message: `Catalog index redirected with HTTP ${String(response.status)}.`,
      };
    }
    const read = await readLimitBytes({
      headers: response.headers,
      body: response.body,
      maxBytes: target.maxBytes,
      label: "Catalog index response",
    });
    if (!read.ok) {
      return { ok: false, kind: "upstream-refused", message: read.message };
    }
    const text = new TextDecoder("utf-8").decode(read.bytes);
    if (!response.ok) {
      return {
        ok: false,
        kind: "upstream-refused",
        message: `Catalog index returned HTTP ${String(response.status)}: ${text.slice(0, 240)}`,
      };
    }
    try {
      const body: unknown = JSON.parse(text);
      return { ok: true, body };
    } catch {
      return {
        ok: false,
        kind: "upstream-refused",
        message: "Catalog index returned invalid JSON.",
      };
    }
  } catch (error) {
    return {
      ok: false,
      kind: "network-failed",
      message:
        error instanceof Error
          ? error.message
          : "Catalog index request failed.",
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function validateSearchInputs(
  request: CatalogIndexSearchRequest,
  host: CatalogIndexHost,
):
  | {
      readonly ok: true;
      readonly query: SearchQuery;
      readonly limit: SearchLimit;
      readonly offset: SearchOffset;
      readonly target: IndexTarget;
    }
  | { readonly ok: false; readonly message: string } {
  const query = parseSearchQuery(request.query);
  if (!query.ok) return query;
  const limit = parseSearchLimit(request.limit);
  if (!limit.ok) return limit;
  const offset = parseSearchOffset(request.offset);
  if (!offset.ok) return offset;
  if (
    request.yearFrom !== undefined &&
    request.yearTo !== undefined &&
    request.yearFrom > request.yearTo
  ) {
    return {
      ok: false,
      message: "Invalid year range: year-from must not exceed year-to.",
    };
  }
  const target = resolveIndexTarget(request.indexUrl, host);
  if (!target.ok) return target;
  return {
    ok: true,
    query: query.value,
    limit: limit.value,
    offset: offset.value,
    target: target.value,
  };
}

export async function searchCatalogIndex(
  request: CatalogIndexSearchRequest,
  host: CatalogIndexHost,
): Promise<CatalogIndexSearchResult> {
  const parsed = validateSearchInputs(request, host);
  if (!parsed.ok) return { kind: "invalid-input", message: parsed.message };
  const payload = buildSearchPayload(
    parsed.query,
    parsed.limit,
    parsed.offset,
    request,
  );
  const fetched = await postIndexSearch(parsed.target, payload, host.signal);
  if (!fetched.ok) return { kind: fetched.kind, message: fetched.message };
  return {
    kind: "completed",
    query: parsed.query,
    limit: parsed.limit,
    offset: parsed.offset,
    ...parseSearchResult(fetched.body),
  };
}

export async function readCatalogRecord(
  request: { readonly id: string; readonly indexUrl?: string | undefined },
  host: CatalogIndexHost,
): Promise<CatalogIndexRecordResult> {
  const id = parseCatalogRecordId(request.id);
  if (!id.ok) return { kind: "invalid-input", message: id.message };
  const target = resolveIndexTarget(request.indexUrl, host);
  if (!target.ok) return { kind: "invalid-input", message: target.message };
  const fetched = await postIndexSearch(
    target.value,
    {
      size: 1,
      _source: ["id", "file_unified_data"],
      query: { ids: { values: [id.value.value] } },
    },
    host.signal,
  );
  if (!fetched.ok) return { kind: fetched.kind, message: fetched.message };
  const first = parseSearchResult(fetched.body).records[0];
  if (first === undefined) return { kind: "not-found", id: id.value };
  return { kind: "found", record: first };
}
