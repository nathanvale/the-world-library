import type { JsonValue } from "agent-cli-kernel";

export const mcpCatalogServer: JsonValue[] = [
  {
    name: "search_catalog",
    description:
      "Search the read-only bibliographic catalog index and return normalized metadata records without downloading files.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 512,
          description: "Free-text search query (title, author, ISBN, or DOI).",
        },
        language: {
          type: "string",
          minLength: 2,
          maxLength: 16,
          description: "Optional ISO language code filter (for example en).",
        },
        extension: {
          type: "string",
          minLength: 1,
          maxLength: 16,
          description:
            "Optional file extension filter (for example pdf, epub).",
        },
        content_type: {
          type: "string",
          minLength: 1,
          maxLength: 64,
          description:
            "Optional content type filter (for example book_nonfiction).",
        },
        year_from: {
          type: "integer",
          minimum: 1,
          maximum: 9999,
          description: "Optional inclusive start publication year.",
        },
        year_to: {
          type: "integer",
          minimum: 1,
          maximum: 9999,
          description: "Optional inclusive end publication year.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "Maximum catalog records to return (default 10).",
        },
        offset: {
          type: "integer",
          minimum: 0,
          maximum: 10_000,
          description: "Number of leading records to skip (default 0).",
        },
      },
    },
  },
  {
    name: "get_catalog_record",
    description:
      "Read normalized bibliographic metadata for one catalog record identifier (for example md5:<32-hex>) without downloading files.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: {
          type: "string",
          minLength: 1,
          maxLength: 256,
          description:
            "Canonical catalog record identifier (for example md5:<32-hex>).",
        },
      },
    },
  },
];
