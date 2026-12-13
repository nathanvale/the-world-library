import type { JsonValue } from "agent-cli-kernel";
import { searchRankings } from "./search-ranking.ts";

type McpToolAnnotations = {
  readonly title: string;
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
};

type McpToolDefinition = {
  readonly name: string;
  readonly description: string;
  readonly annotations: McpToolAnnotations;
  readonly inputSchema: JsonValue;
  readonly outputSchema: JsonValue;
};

const catalogContentTypes = [
  "book_nonfiction",
  "book_fiction",
  "book_unknown",
  "book_comic",
  "magazine",
  "journal_article",
  "standards_document",
  "musical_score",
  "audiobook",
  "other",
] as const;

const compactRecordProperties = {
  id: { type: "string" },
  md5: { type: ["string", "null"] },
  title: { type: "string" },
  author: { type: "string" },
  year: { type: ["string", "null"] },
  languages: { type: "array", items: { type: "string" } },
  extension: { type: ["string", "null"] },
  filesize_bytes: { type: ["integer", "null"] },
  content_type: { type: ["string", "null"] },
  score: { type: ["number", "null"] },
} as const;

export const mcpCatalogServer = [
  {
    name: "search_catalog",
    description:
      "Search the read-only Elasticsearch bibliographic catalog (aarecords__*) and return compact metadata summaries without downloading files. Decompose natural-language requests: strip filter words (format like pdf/epub, language like English/en, year ranges, and book/magazine type) out of query and pass them in extension, language, year_from, year_to, and content_type. Query uses cross_fields matching across title, author, ISBN-13, DOI, publisher, and text so mixed author+title queries work well. If total is 0, recover by removing filters in order (content_type -> extension -> year_from/year_to -> language) and simplifying query to core title and author surname. total counts matches only up to 1000, so a total of 1000 means 1000 or more. Call get_catalog_record with a result id for full description, publisher, edition, and identifiers.",
    annotations: {
      title: "Search Catalog",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 512,
          description:
            "Core free-text search terms (title, author, ISBN-13, or DOI). Exclude format, language, year, and content-type words that belong in the filter arguments.",
          examples: [
            "Buzsaki Rhythms of the brain",
            "9780195301069",
            "10.1038/nature12373",
          ],
        },
        language: {
          type: "string",
          minLength: 2,
          maxLength: 16,
          pattern: "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$",
          description:
            "Exact language code filter (lowercase ISO 639-1/2 with optional BCP-47 script subtag). Never pass English prose names like 'English'.",
          examples: ["en", "es", "fr", "de", "zh", "zh-Hant"],
        },
        extension: {
          type: "string",
          minLength: 1,
          maxLength: 64,
          pattern: "^[a-z0-9]+(,[a-z0-9]+)*$",
          description:
            "Exact lowercase file extension without a leading dot, or several joined by commas to match any of them.",
          examples: ["pdf", "epub", "epub,pdf", "djvu", "mobi", "fb2", "cbz"],
        },
        content_type: {
          type: "string",
          enum: [...catalogContentTypes],
          description:
            "Exact catalog content type filter. Omit when unsure, as many records are indexed as book_unknown.",
          examples: ["book_nonfiction", "book_fiction", "magazine"],
        },
        year_from: {
          type: "integer",
          minimum: 1,
          maximum: 9999,
          description: "Optional inclusive start publication year (4-digit).",
          examples: [2000],
        },
        year_to: {
          type: "integer",
          minimum: 1,
          maximum: 9999,
          description: "Optional inclusive end publication year (4-digit).",
          examples: [2025],
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 10,
          description:
            "Maximum compact catalog summaries to return (default 10; prefer 5-10 to keep context compact).",
          examples: [5, 10],
        },
        offset: {
          type: "integer",
          minimum: 0,
          maximum: 10_000,
          default: 0,
          description: "Number of leading records to skip for pagination.",
          examples: [0, 10],
        },
        ranking: {
          type: "string",
          enum: [...searchRankings],
          default: "plain",
          description:
            "Search Ranking. plain keeps the catalog index's own relevance; filler-last moves Filler (books made to be found in a search rather than read) below every other result.",
        },
      },
    },
    outputSchema: {
      type: "object",
      required: ["query", "total", "took_ms", "limit", "offset", "results"],
      properties: {
        query: { type: "string" },
        total: {
          type: "integer",
          minimum: 0,
          maximum: 1000,
          description:
            "Number of matching records, counted up to 1000. A value of 1000 means 1000 or more.",
        },
        took_ms: { type: "integer" },
        limit: { type: "integer" },
        offset: { type: "integer" },
        results: {
          type: "array",
          items: { type: "object", properties: compactRecordProperties },
        },
      },
    },
  },
  {
    name: "get_catalog_record",
    description:
      "Read full normalized bibliographic metadata (including publisher, edition, description, ISBN-10/13, DOI, and Open Library identifiers) for one exact catalog record identifier returned by search_catalog, without downloading files.",
    annotations: {
      title: "Get Catalog Record",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: {
          type: "string",
          minLength: 1,
          maxLength: 256,
          pattern: "^[^\\s]+$",
          description:
            "Exact canonical catalog record identifier returned by search_catalog (for example md5:<32-hex>).",
          examples: ["md5:003ae617fbaba357b52f2f0c2b6a21dd"],
        },
      },
    },
    outputSchema: {
      type: "object",
      required: ["record"],
      properties: {
        record: {
          type: "object",
          properties: {
            ...compactRecordProperties,
            publisher: { type: "string" },
            edition: { type: "string" },
            description: { type: "string" },
            identifiers: {
              type: "object",
              properties: {
                isbn10: { type: "array", items: { type: "string" } },
                isbn13: { type: "array", items: { type: "string" } },
                doi: { type: "array", items: { type: "string" } },
                open_library: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
      },
    },
  },
  {
    name: "list_pending_downloads",
    description:
      "List unfinished library file downloads recorded in local state on the MCP server. Call this after DOMAIN_LIBRARY_DOWNLOAD_HELD, DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED, or DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED to see which destination paths are currently blocked; pick a different filename or ask the user to inspect/clear the pending case before retrying.",
    annotations: {
      title: "List Pending Downloads",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
    outputSchema: {
      type: "object",
      required: ["unfinished"],
      properties: {
        unfinished: {
          type: "array",
          items: {
            type: "object",
            required: [
              "operationId",
              "commandIdentity",
              "destination",
              "effects",
            ],
            properties: {
              operationId: { type: "string" },
              commandIdentity: { type: "string" },
              destination: { type: ["string", "null"] },
              effects: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
  },
  {
    name: "resolve_fast_download",
    description:
      "Resolve a fast-download link and remaining daily account quota for one confirmed 32-hex MD5 record digest from search_catalog or get_catalog_record. Consumes daily fast-download quota on the configured server host; do not call speculatively. Omit path_index and domain_index unless retrying a specific collection or download server refusal.",
    annotations: {
      title: "Resolve Fast Download",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["md5"],
      properties: {
        md5: {
          type: "string",
          minLength: 32,
          maxLength: 32,
          pattern: "^[0-9a-fA-F]{32}$",
          description: "Confirmed 32-hex-character MD5 record digest.",
          examples: ["003ae617fbaba357b52f2f0c2b6a21dd"],
        },
        path_index: {
          type: "integer",
          minimum: 0,
          maximum: 1_000_000,
          description:
            "Optional non-negative collection index. Omit unless retrying a collection failure.",
          examples: [0],
        },
        domain_index: {
          type: "integer",
          minimum: 0,
          maximum: 1_000_000,
          description:
            "Optional non-negative download server index. Omit unless retrying a download server failure.",
          examples: [0],
        },
      },
    },
    outputSchema: {
      type: "object",
      required: ["md5", "download_url", "account_fast_download_info"],
      properties: {
        md5: { type: "string" },
        download_url: { type: "string" },
        account_fast_download_info: {},
      },
    },
  },
  {
    name: "download_library_file",
    description:
      "Resolve a fast-download link, download the library file, verify its MD5 record digest, and save it atomically inside the MCP server's configured WORLD_LIBRARY_DOWNLOAD_DIR. Consumes daily fast-download quota. Pass a relative filename or subpath in out (paths escaping WORLD_LIBRARY_DOWNLOAD_DIR are refused). Never pass overwrite: true without explicit user approval. Returns a short-lived signed HTTPS file_url (and resource_link) so any client or user can fetch the verified file over HTTP. When out already holds a file with this MD5, returns that file with already_saved: true and uses no quota. On DOMAIN_LIBRARY_DOWNLOAD_HELD, DOMAIN_LIBRARY_DOWNLOAD_UNRESOLVED, or DOMAIN_LIBRARY_DOWNLOAD_UNCONFIRMED, call list_pending_downloads to inspect blocked destinations.",
    annotations: {
      title: "Download Library File",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["md5", "out"],
      properties: {
        md5: {
          type: "string",
          minLength: 32,
          maxLength: 32,
          pattern: "^[0-9a-fA-F]{32}$",
          description: "Confirmed 32-hex-character MD5 record digest.",
          examples: ["003ae617fbaba357b52f2f0c2b6a21dd"],
        },
        out: {
          type: "string",
          minLength: 1,
          maxLength: 4096,
          description:
            "Relative filename or subpath inside the server's WORLD_LIBRARY_DOWNLOAD_DIR (or existing directory inside it).",
          examples: ["rhythms-of-the-brain.pdf", "neuroscience/buzsaki.pdf"],
        },
        overwrite: {
          type: "boolean",
          default: false,
          description:
            "Replace the destination file if it already exists. Keep false unless the user explicitly approves overwriting.",
        },
        path_index: {
          type: "integer",
          minimum: 0,
          maximum: 1_000_000,
          description:
            "Optional non-negative collection index. Omit unless retrying a collection failure.",
          examples: [0],
        },
        domain_index: {
          type: "integer",
          minimum: 0,
          maximum: 1_000_000,
          description:
            "Optional non-negative download server index. Omit unless retrying a download server failure.",
          examples: [0],
        },
      },
    },
    outputSchema: {
      type: "object",
      required: [
        "md5",
        "path",
        "bytes",
        "download_url",
        "file_url",
        "account_fast_download_info",
      ],
      properties: {
        md5: { type: "string" },
        path: { type: "string" },
        bytes: { type: "integer" },
        download_url: { type: "string" },
        file_url: { type: ["string", "null"] },
        account_fast_download_info: {},
      },
    },
  },
] as const satisfies readonly McpToolDefinition[];

type McpServerName = (typeof mcpCatalogServer)[number]["name"];

export function parseMcpServerName(raw: string): McpServerName | undefined {
  for (const entry of mcpCatalogServer) {
    if (entry.name === raw) return entry.name;
  }
  return undefined;
}
