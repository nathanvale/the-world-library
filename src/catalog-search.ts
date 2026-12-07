import { command, commonCauses } from "agent-cli-kernel";
import { catalogWorkResult, rankCatalogWorks } from "./catalog-rank.ts";
import {
  type CatalogSourceHosts,
  catalogSourceHosts,
  readArchiveManifestations,
  readCatalogSource,
} from "./catalog-sources.ts";
import {
  type ArchiveIdentifier,
  type CatalogManifestation,
  type CatalogSource,
  type CatalogSourceRecord,
  type CatalogWork,
  catalogSources,
} from "./catalog-work.ts";
import { type Milliseconds, parseMilliseconds } from "./fast-download.ts";
import { searchStations } from "./library-causes.ts";

const searchIdentity = "the-world-library.search";
const unchangedSuccess =
  "SUCCESS_UNCHANGED" as const satisfies keyof typeof commonCauses;
const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

const searchQueryTag: unique symbol = Symbol("SearchQuery");
const searchLimitTag: unique symbol = Symbol("SearchLimit");

type SearchQuery = {
  readonly [searchQueryTag]: true;
  readonly value: string;
};

type SearchLimit = {
  readonly [searchLimitTag]: true;
  readonly value: number;
};

type CatalogSourceFailure = {
  readonly source: CatalogSource;
  readonly stage: "search" | "enrich";
  readonly archiveId: string | null;
  readonly message: string;
};

type CatalogSearchRequest = {
  readonly query: string;
  readonly sources?: readonly string[] | undefined;
  readonly limit?: number | undefined;
  readonly onlyWithMd5?: boolean | undefined;
};

type CatalogSearchHost = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly origins?: Partial<CatalogSourceHosts> | undefined;
  readonly searchTimeoutMs?: Milliseconds | undefined;
  readonly enrichmentConcurrency?: number | undefined;
  readonly maxSearchBytes?: number | undefined;
  readonly maxMetadataBytes?: number | undefined;
  readonly signal?: AbortSignal | undefined;
};

type CatalogSearchResult =
  | {
      readonly kind: "completed";
      readonly query: SearchQuery;
      readonly sourcesQueried: readonly CatalogSource[];
      readonly works: readonly CatalogWork[];
      readonly sourceErrors: readonly CatalogSourceFailure[];
    }
  | { readonly kind: "invalid-input"; readonly message: string }
  | {
      readonly kind: "all-sources-failed";
      readonly message: string;
      readonly sourceErrors: readonly CatalogSourceFailure[];
    };

const MAX_QUERY_LENGTH = 512;
const DEFAULT_SEARCH_LIMIT = 5;
const MAX_SEARCH_LIMIT = 20;
const DEFAULT_ENRICHMENT_CONCURRENCY = 3;
const DEFAULT_MAX_SEARCH_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_METADATA_BYTES = 5 * 1024 * 1024;

function defaultSearchTimeout(): Milliseconds {
  const parsed = parseMilliseconds(10_000);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

const DEFAULT_SEARCH_TIMEOUT = defaultSearchTimeout();

export function parseSearchQuery(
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

export function parseSearchLimit(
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

function parseCatalogSourceList(
  requested: readonly string[] | undefined,
):
  | { readonly ok: true; readonly value: readonly CatalogSource[] }
  | { readonly ok: false; readonly message: string } {
  if (requested === undefined || requested.length === 0) {
    return { ok: true, value: [...catalogSources] };
  }
  const out: CatalogSource[] = [];
  for (const raw of requested) {
    const matched = catalogSources.find((candidate) => candidate === raw);
    if (matched === undefined) {
      return {
        ok: false,
        message: `Unknown catalog source: ${raw}. Expected one of ${catalogSources.join(", ")}.`,
      };
    }
    if (!out.includes(matched)) out.push(matched);
  }
  return { ok: true, value: out };
}

function uniqueArchiveIdsFrom(
  records: readonly CatalogSourceRecord[],
  maxCount: number,
): ArchiveIdentifier[] {
  const out: ArchiveIdentifier[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const archiveId of record.archiveIds) {
      if (seen.has(archiveId.value)) continue;
      seen.add(archiveId.value);
      out.push(archiveId);
      if (out.length >= maxCount) return out;
    }
  }
  return out;
}

async function enrichArchiveManifestations(options: {
  readonly archiveIds: readonly ArchiveIdentifier[];
  readonly origin: string;
  readonly timeout: Milliseconds;
  readonly maxBytes: number;
  readonly concurrency: number;
  readonly mailto: string | undefined;
  readonly signal: AbortSignal | undefined;
}): Promise<{
  readonly manifestationsByArchive: Map<
    string,
    readonly CatalogManifestation[]
  >;
  readonly errors: CatalogSourceFailure[];
}> {
  const manifestationsByArchive = new Map<
    string,
    readonly CatalogManifestation[]
  >();
  const errors: CatalogSourceFailure[] = [];
  if (options.archiveIds.length === 0) {
    return { manifestationsByArchive, errors };
  }
  const workerCount = Math.max(
    1,
    Math.min(Math.trunc(options.concurrency), options.archiveIds.length),
  );
  let cursor = 0;

  async function worker(): Promise<void> {
    for (;;) {
      if (options.signal?.aborted) return;
      const index = cursor;
      if (index >= options.archiveIds.length) return;
      cursor += 1;
      const archiveId = options.archiveIds[index];
      if (archiveId === undefined) return;
      const fetched = await readArchiveManifestations({
        origin: options.origin,
        archiveId,
        timeout: options.timeout,
        maxBytes: options.maxBytes,
        mailto: options.mailto,
        signal: options.signal,
      });
      if (fetched.ok) {
        manifestationsByArchive.set(
          fetched.archiveId.value,
          fetched.manifestations,
        );
      } else {
        errors.push({
          source: "internet-archive",
          stage: "enrich",
          archiveId: fetched.archiveId.value,
          message: fetched.message,
        });
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { manifestationsByArchive, errors };
}

function resolvedOrigins(
  overrides: Partial<CatalogSourceHosts> | undefined,
): CatalogSourceHosts {
  if (overrides === undefined) return catalogSourceHosts;
  return {
    "internet-archive":
      overrides["internet-archive"] ?? catalogSourceHosts["internet-archive"],
    "open-library":
      overrides["open-library"] ?? catalogSourceHosts["open-library"],
    gutendex: overrides.gutendex ?? catalogSourceHosts.gutendex,
    crossref: overrides.crossref ?? catalogSourceHosts.crossref,
    openalex: overrides.openalex ?? catalogSourceHosts.openalex,
  };
}

function collectSourceOutcomes(
  sources: readonly CatalogSource[],
  settled: readonly PromiseSettledResult<
    Awaited<ReturnType<typeof readCatalogSource>>
  >[],
): {
  readonly records: CatalogSourceRecord[];
  readonly sourceErrors: CatalogSourceFailure[];
  readonly succeededCount: number;
} {
  const records: CatalogSourceRecord[] = [];
  const sourceErrors: CatalogSourceFailure[] = [];
  let succeededCount = 0;

  for (const [index, outcome] of settled.entries()) {
    const source = sources[index];
    if (source === undefined) continue;
    if (outcome.status === "rejected") {
      sourceErrors.push({
        source,
        stage: "search",
        archiveId: null,
        message:
          outcome.reason instanceof Error
            ? outcome.reason.message
            : "source search failed",
      });
      continue;
    }
    if (!outcome.value.ok) {
      sourceErrors.push({
        source: outcome.value.source,
        stage: "search",
        archiveId: null,
        message: outcome.value.message,
      });
      continue;
    }
    succeededCount += 1;
    records.push(...outcome.value.records);
  }

  return { records, sourceErrors, succeededCount };
}

async function runCatalogSearch(
  request: CatalogSearchRequest,
  host: CatalogSearchHost,
): Promise<CatalogSearchResult> {
  const query = parseSearchQuery(request.query);
  if (!query.ok) return { kind: "invalid-input", message: query.message };
  const limit = parseSearchLimit(request.limit);
  if (!limit.ok) return { kind: "invalid-input", message: limit.message };
  const sourcesParsed = parseCatalogSourceList(request.sources);
  if (!sourcesParsed.ok) {
    return { kind: "invalid-input", message: sourcesParsed.message };
  }

  const sources = sourcesParsed.value;
  const origins = resolvedOrigins(host.origins);
  const timeout = host.searchTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT;
  const maxSearchBytes = host.maxSearchBytes ?? DEFAULT_MAX_SEARCH_BYTES;
  const maxMetadataBytes = host.maxMetadataBytes ?? DEFAULT_MAX_METADATA_BYTES;
  const mailto = host.env.WORLD_LIBRARY_MAILTO?.trim();

  const settled = await Promise.allSettled(
    sources.map((source) =>
      readCatalogSource({
        source,
        origin: origins[source],
        query: query.value.value,
        limit: limit.value.value,
        timeout,
        maxBytes: maxSearchBytes,
        mailto,
        signal: host.signal,
      }),
    ),
  );

  const { records, sourceErrors, succeededCount } = collectSourceOutcomes(
    sources,
    settled,
  );

  if (succeededCount === 0) {
    const summary = sourceErrors
      .map((entry) => `${entry.source}: ${entry.message}`)
      .join("; ");
    return {
      kind: "all-sources-failed",
      message: `All catalog sources failed: ${summary}`,
      sourceErrors,
    };
  }

  const archiveIds = uniqueArchiveIdsFrom(records, limit.value.value);
  const enriched = await enrichArchiveManifestations({
    archiveIds,
    origin: origins["internet-archive"],
    timeout,
    maxBytes: maxMetadataBytes,
    concurrency: host.enrichmentConcurrency ?? DEFAULT_ENRICHMENT_CONCURRENCY,
    mailto,
    signal: host.signal,
  });
  sourceErrors.push(...enriched.errors);

  const linked = rankCatalogWorks({
    records,
    manifestationsByArchive: enriched.manifestationsByArchive,
  });
  const works =
    request.onlyWithMd5 === true
      ? linked.filter((work) => work.manifestations.length > 0)
      : linked;

  return {
    kind: "completed",
    query: query.value,
    sourcesQueried: sources,
    works,
    sourceErrors,
  };
}

export function createCatalogSearch(host: CatalogSearchHost) {
  return command({
    identity: searchIdentity,
    route: ["search"],
    summary:
      "Search public bibliographic catalogs, link duplicate works, rank with RRF, and enrich MD5 manifestations.",
    input: {
      arguments: [
        {
          name: "query",
          summary: "Free-text search query (title, author, ISBN, or DOI).",
          required: true,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 512,
            choices: null,
            pattern: null,
          },
        },
      ],
      options: [
        {
          name: "--source",
          aliases: [],
          summary:
            "Catalog source to query (repeatable; defaults to all five sources).",
          required: false,
          repeatable: true,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 32,
            choices: catalogSources,
            pattern: null,
          },
        },
        {
          name: "--limit",
          aliases: [],
          summary:
            "Maximum results per source and metadata enrichments (1 to 20).",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: 20 },
        },
        {
          name: "--only-with-md5",
          aliases: [],
          summary:
            "Return only works that carry at least one MD5 manifestation.",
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
    stations: searchStations(),
    run: async (input, context) => {
      const outcome = await runCatalogSearch(
        {
          query: input.query,
          sources: input["--source"],
          limit: input["--limit"],
          onlyWithMd5: input["--only-with-md5"] === true,
        },
        { ...host, signal: context.signal },
      );
      if (outcome.kind === "invalid-input") {
        return context.result(
          {
            commandIdentity: searchIdentity,
            causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      if (outcome.kind === "all-sources-failed") {
        return context.result(
          {
            commandIdentity: searchIdentity,
            causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      return context.result(
        { commandIdentity: searchIdentity, causeCode: unchangedSuccess },
        {
          message: `Found ${String(outcome.works.length)} work(s) across ${String(outcome.sourcesQueried.length)} source(s).`,
          data: {
            query: outcome.query.value,
            sources_queried: [...outcome.sourcesQueried],
            results: outcome.works.map(catalogWorkResult),
            source_errors: outcome.sourceErrors.map((err) => ({
              source: err.source,
              stage: err.stage,
              archive_id: err.archiveId,
              message: err.message,
            })),
          },
          effects: noEffects,
        },
      );
    },
  });
}
