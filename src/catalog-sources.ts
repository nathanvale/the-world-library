import {
  type ArchiveIdentifier,
  type CatalogManifestation,
  type CatalogSource,
  type CatalogSourceRecord,
  parseArchiveManifestations,
  parseCatalogSourceRecords,
} from "./catalog-work.ts";
import { type Milliseconds, requestSignal } from "./fast-download.ts";

export type CatalogSourceHosts = Readonly<Record<CatalogSource, string>>;

type CatalogSourceReadResult =
  | {
      readonly ok: true;
      readonly source: CatalogSource;
      readonly records: readonly CatalogSourceRecord[];
    }
  | {
      readonly ok: false;
      readonly source: CatalogSource;
      readonly message: string;
    };

type ArchiveManifestationResult =
  | {
      readonly ok: true;
      readonly archiveId: ArchiveIdentifier;
      readonly manifestations: readonly CatalogManifestation[];
    }
  | {
      readonly ok: false;
      readonly archiveId: ArchiveIdentifier;
      readonly message: string;
    };

export const catalogSourceHosts: CatalogSourceHosts = {
  "internet-archive": "https://archive.org",
  "open-library": "https://openlibrary.org",
  gutendex: "https://gutendex.com",
  crossref: "https://api.crossref.org",
  openalex: "https://api.openalex.org",
};

const DEFAULT_USER_AGENT =
  "the-world-library/0.1 (+https://github.com/nathanvale/the-world-library)";

function buildHeaders(mailto: string | undefined): Record<string, string> {
  const cleanMailto = mailto?.trim();
  const userAgent =
    cleanMailto !== undefined && cleanMailto !== ""
      ? `the-world-library/0.1 (mailto:${cleanMailto}; +https://github.com/nathanvale/the-world-library)`
      : DEFAULT_USER_AGENT;
  return { accept: "application/json", "user-agent": userAgent };
}

type BoundedJsonResult =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly message: string };

export async function readSourceResult(options: {
  readonly response: Response;
  readonly maxBytes: number;
}): Promise<BoundedJsonResult> {
  const { response, maxBytes } = options;
  if (response.body === null) {
    return { ok: false, message: "Upstream returned an empty body." };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      const chunk: unknown = next.value;
      if (!(chunk instanceof Uint8Array)) {
        return {
          ok: false,
          message: "Upstream returned non-binary stream data.",
        };
      }
      if (totalBytes + chunk.byteLength > maxBytes) {
        await reader.cancel();
        return {
          ok: false,
          message: `Upstream response exceeded ${String(maxBytes)} byte limit.`,
        };
      }
      chunks.push(chunk);
      totalBytes += chunk.byteLength;
    }
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "stream read failed";
    return { ok: false, message: detail };
  } finally {
    reader.releaseLock();
  }
  const joined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const text = new TextDecoder("utf-8").decode(joined);
    const parsed: unknown = JSON.parse(text);
    return { ok: true, body: parsed };
  } catch {
    return { ok: false, message: "Upstream returned invalid JSON." };
  }
}

async function fetchJsonDocument(options: {
  readonly url: URL;
  readonly timeout: Milliseconds;
  readonly maxBytes: number;
  readonly mailto: string | undefined;
  readonly signal: AbortSignal | undefined;
}): Promise<BoundedJsonResult> {
  let response: Response;
  try {
    response = await fetch(options.url, {
      method: "GET",
      redirect: "follow",
      headers: buildHeaders(options.mailto),
      signal: requestSignal({
        timeout: options.timeout,
        outerSignal: options.signal,
      }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "request failed";
    return { ok: false, message: detail };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { ok: false, message: `HTTP ${String(response.status)}` };
  }
  return await readSourceResult({ response, maxBytes: options.maxBytes });
}

type SourceUrlBuilder = (options: {
  readonly origin: string;
  readonly query: string;
  readonly limit: number;
  readonly mailto: string | undefined;
}) => URL;

function buildOriginUrl(origin: string, pathname: string): URL {
  const base = new URL(origin);
  const trimmedBase = base.pathname.endsWith("/")
    ? base.pathname.slice(0, -1)
    : base.pathname;
  const url = new URL(base.origin);
  url.pathname = `${trimmedBase}${pathname}`;
  return url;
}

const sourceUrlBuilders: Readonly<Record<CatalogSource, SourceUrlBuilder>> = {
  "internet-archive": ({ origin, query, limit }) => {
    const url = buildOriginUrl(origin, "/advancedsearch.php");
    const scopedQuery = /\bmediatype:/i.test(query)
      ? query
      : `(${query}) AND mediatype:texts`;
    url.searchParams.set("q", scopedQuery);
    url.searchParams.set("output", "json");
    url.searchParams.set("rows", String(limit));
    url.searchParams.set("page", "1");
    for (const field of ["identifier", "title", "creator", "year", "isbn"]) {
      url.searchParams.append("fl[]", field);
    }
    return url;
  },
  "open-library": ({ origin, query, limit }) => {
    const url = buildOriginUrl(origin, "/search.json");
    url.searchParams.set("q", query);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set(
      "fields",
      "key,title,author_name,first_publish_year,isbn,ia",
    );
    return url;
  },
  gutendex: ({ origin, query }) => {
    const url = buildOriginUrl(origin, "/books/");
    url.searchParams.set("search", query);
    return url;
  },
  crossref: ({ origin, query, limit, mailto }) => {
    const url = buildOriginUrl(origin, "/works");
    url.searchParams.set("query", query);
    url.searchParams.set("rows", String(limit));
    if (mailto !== undefined && mailto.trim() !== "") {
      url.searchParams.set("mailto", mailto.trim());
    }
    return url;
  },
  openalex: ({ origin, query, limit, mailto }) => {
    const url = buildOriginUrl(origin, "/works");
    url.searchParams.set("search", query);
    url.searchParams.set("per-page", String(limit));
    if (mailto !== undefined && mailto.trim() !== "") {
      url.searchParams.set("mailto", mailto.trim());
    }
    return url;
  },
};

export async function readCatalogSource(options: {
  readonly source: CatalogSource;
  readonly origin: string;
  readonly query: string;
  readonly limit: number;
  readonly timeout: Milliseconds;
  readonly maxBytes: number;
  readonly mailto: string | undefined;
  readonly signal: AbortSignal | undefined;
}): Promise<CatalogSourceReadResult> {
  const url = sourceUrlBuilders[options.source](options);
  const fetched = await fetchJsonDocument({
    url,
    timeout: options.timeout,
    maxBytes: options.maxBytes,
    mailto: options.mailto,
    signal: options.signal,
  });
  if (!fetched.ok) {
    return { ok: false, source: options.source, message: fetched.message };
  }
  return {
    ok: true,
    source: options.source,
    records: parseCatalogSourceRecords({
      source: options.source,
      body: fetched.body,
      limit: options.limit,
    }),
  };
}

export async function readArchiveManifestations(options: {
  readonly origin: string;
  readonly archiveId: ArchiveIdentifier;
  readonly timeout: Milliseconds;
  readonly maxBytes: number;
  readonly mailto: string | undefined;
  readonly signal: AbortSignal | undefined;
}): Promise<ArchiveManifestationResult> {
  const url = buildOriginUrl(
    options.origin,
    `/metadata/${encodeURIComponent(options.archiveId.value)}`,
  );
  const fetched = await fetchJsonDocument({
    url,
    timeout: options.timeout,
    maxBytes: options.maxBytes,
    mailto: options.mailto,
    signal: options.signal,
  });
  if (!fetched.ok) {
    return {
      ok: false,
      archiveId: options.archiveId,
      message: fetched.message,
    };
  }
  return {
    ok: true,
    archiveId: options.archiveId,
    manifestations: parseArchiveManifestations(fetched.body, options.archiveId),
  };
}
