import { command, commonCauses, station } from "agent-cli-kernel";
import {
  type CatalogIndexHost,
  readCatalogRecord,
  searchCatalogIndex,
} from "./catalog-index.ts";
import { catalogRecordResult, catalogSearchResult } from "./catalog-record.ts";
import { libraryCauses } from "./library-causes.ts";
import { searchRankings } from "./search-ranking.ts";

const searchIdentity = "the-world-library.search";
const recordIdentity = "the-world-library.record";
const unchangedSuccess =
  "SUCCESS_UNCHANGED" as const satisfies keyof typeof commonCauses;
const stationWords = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

function sharedIndexStations<
  TIdentity extends typeof searchIdentity | typeof recordIdentity,
>(commandIdentity: TIdentity) {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      trigger:
        "The search query, record identifier, bounds, or catalog index URL is invalid.",
      repairAction:
        "Fix the query, identifier, filter bounds, or --index-url and rerun.",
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
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      trigger:
        "The catalog index refused the request, redirected, exceeded the response limit, or returned invalid JSON.",
      repairAction:
        "Check that the catalog index is running and WORLD_LIBRARY_INDEX_URL / WORLD_LIBRARY_INDEX_NAME point to a healthy Elasticsearch index.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Inspect the catalog index health and rerun.",
        },
      },
      independentObservable: `${commandIdentity}:upstream-refused`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity,
      causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
      trigger:
        "The catalog index request timed out or failed at the transport layer.",
      repairAction: "Verify connectivity to WORLD_LIBRARY_INDEX_URL and rerun.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Verify connectivity to WORLD_LIBRARY_INDEX_URL and rerun.",
        },
      },
      independentObservable: `${commandIdentity}:network-failed`,
    }),
  ] as const;
}

function searchStations() {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: searchIdentity,
      causeCode: unchangedSuccess,
      trigger:
        "The catalog index answered and matching catalog records were returned.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: `${searchIdentity}:completed`,
    }),
    ...sharedIndexStations(searchIdentity),
  ] as const;
}

function recordStations() {
  return [
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: recordIdentity,
      causeCode: unchangedSuccess,
      trigger: "The catalog index returned the requested catalog record.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: `${recordIdentity}:found`,
    }),
    station(libraryCauses, {
      ...stationWords,
      commandIdentity: recordIdentity,
      causeCode: "DOMAIN_LIBRARY_RECORD_NOT_FOUND",
      trigger: "No catalog record matched the requested identifier.",
      repairAction:
        "Verify the catalog record identifier (for example md5:<32-hex>) using search first.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Run search to find a valid catalog record identifier.",
        },
      },
      independentObservable: `${recordIdentity}:not-found`,
    }),
    ...sharedIndexStations(recordIdentity),
  ] as const;
}
const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

const indexUrlOption = {
  name: "--index-url",
  aliases: [],
  summary:
    "Optional catalog index URL overriding WORLD_LIBRARY_INDEX_URL (default http://127.0.0.1:9200).",
  required: false,
  repeatable: false,
  value: {
    kind: "string",
    minLength: 1,
    maxLength: 2048,
    choices: null,
    pattern: null,
  },
} as const;

export function createCatalogSearch(host: CatalogIndexHost) {
  return command({
    identity: searchIdentity,
    route: ["search"],
    summary:
      "Search the read-only catalog index for compact bibliographic summaries without downloading files; total counts matches up to 1000 (total_relation gte means 1000 or more), and record returns full metadata.",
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
          name: "--language",
          aliases: [],
          summary: "Optional ISO language code filter (for example en).",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 2,
            maxLength: 16,
            choices: null,
            pattern: null,
          },
        },
        {
          name: "--extension",
          aliases: [],
          summary:
            "Optional file extension filter (for example pdf), or several joined by commas (epub,pdf) to match any of them.",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 16,
            choices: null,
            pattern: null,
          },
        },
        {
          name: "--content-type",
          aliases: [],
          summary:
            "Optional content type filter (for example book_nonfiction).",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 64,
            choices: null,
            pattern: null,
          },
        },
        {
          name: "--year-from",
          aliases: [],
          summary: "Optional inclusive start publication year filter.",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: 9999 },
        },
        {
          name: "--year-to",
          aliases: [],
          summary: "Optional inclusive end publication year filter.",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: 9999 },
        },
        {
          name: "--limit",
          aliases: [],
          summary: "Maximum catalog records to return (1 to 50).",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: 50 },
        },
        {
          name: "--offset",
          aliases: [],
          summary: "Number of leading catalog records to skip (0 to 10000).",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 0, maximum: 10_000 },
        },
        {
          name: "--ranking",
          aliases: [],
          summary:
            "Search Ranking: plain (the catalog index's own relevance, the default) or filler-last (moves Filler below every other result).",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 16,
            choices: [...searchRankings],
            pattern: null,
          },
        },
        indexUrlOption,
      ],
      constraints: [],
      deadlineSupported: true,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    stations: searchStations(),
    run: async (input, context) => {
      const outcome = await searchCatalogIndex(
        {
          query: input.query,
          language: input["--language"],
          extension: input["--extension"],
          contentType: input["--content-type"],
          yearFrom: input["--year-from"],
          yearTo: input["--year-to"],
          limit: input["--limit"],
          offset: input["--offset"],
          ranking: input["--ranking"],
          indexUrl: input["--index-url"],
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
      if (outcome.kind === "upstream-refused") {
        return context.result(
          {
            commandIdentity: searchIdentity,
            causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      if (outcome.kind === "network-failed") {
        return context.result(
          {
            commandIdentity: searchIdentity,
            causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      return context.result(
        { commandIdentity: searchIdentity, causeCode: unchangedSuccess },
        {
          message: `Found ${outcome.totalRelation === "gte" ? `${String(outcome.total)} or more` : String(outcome.total)} record(s), returning ${String(outcome.records.length)}.`,
          data: {
            query: outcome.query.value,
            total: outcome.total,
            total_relation: outcome.totalRelation,
            took_ms: outcome.tookMs,
            limit: outcome.limit.value,
            offset: outcome.offset.value,
            results: outcome.records.map(catalogSearchResult),
          },
          effects: noEffects,
        },
      );
    },
  });
}

export function createCatalogRecord(host: CatalogIndexHost) {
  return command({
    identity: recordIdentity,
    route: ["record"],
    summary:
      "Read normalized bibliographic metadata for one catalog record identifier without downloading files.",
    input: {
      arguments: [
        {
          name: "id",
          summary: "Catalog record identifier (for example md5:<32-hex>).",
          required: true,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 256,
            choices: null,
            pattern: null,
          },
        },
      ],
      options: [indexUrlOption],
      constraints: [],
      deadlineSupported: true,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    stations: recordStations(),
    run: async (input, context) => {
      const outcome = await readCatalogRecord(
        {
          id: input.id,
          indexUrl: input["--index-url"],
        },
        { ...host, signal: context.signal },
      );
      if (outcome.kind === "invalid-input") {
        return context.result(
          {
            commandIdentity: recordIdentity,
            causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      if (outcome.kind === "not-found") {
        return context.result(
          {
            commandIdentity: recordIdentity,
            causeCode: "DOMAIN_LIBRARY_RECORD_NOT_FOUND",
          },
          {
            message: `Catalog record not found: ${outcome.id.value}.`,
            data: null,
            effects: noEffects,
          },
        );
      }
      if (outcome.kind === "upstream-refused") {
        return context.result(
          {
            commandIdentity: recordIdentity,
            causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      if (outcome.kind === "network-failed") {
        return context.result(
          {
            commandIdentity: recordIdentity,
            causeCode: "DOMAIN_LIBRARY_NETWORK_FAILED",
          },
          { message: outcome.message, data: null, effects: noEffects },
        );
      }
      return context.result(
        { commandIdentity: recordIdentity, causeCode: unchangedSuccess },
        {
          message: `Found catalog record ${outcome.record.id}.`,
          data: { record: catalogRecordResult(outcome.record) },
          effects: noEffects,
        },
      );
    },
  });
}
