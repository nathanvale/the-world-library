import { afterEach, describe, expect, test } from "bun:test";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";
import { mcpCatalogServer } from "../src/mcp-catalog.ts";

const activeServers: Array<{ stop(closeActiveConnections?: boolean): void }> =
  [];

afterEach(() => {
  while (activeServers.length > 0) {
    activeServers.pop()?.stop(true);
  }
});

function startIndexServer(
  handler: (request: Request) => Response | Promise<Response>,
) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: handler,
  });
  activeServers.push(server);
  return server;
}

const sampleHit = {
  _index: "aarecords__5",
  _id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
  _score: 14.760056,
  _source: {
    id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
    file_unified_data: {
      title_best: "Rhythms of the brain",
      author_best: "Gyorgy Buzsaki",
      publisher_best: "Oxford University Press, USA",
      edition_varia_best: "1, 2006",
      year_best: "2006",
      language_codes: ["en"],
      extension_best: "pdf",
      filesize_best: 5692773,
      content_type_best: "book_nonfiction",
      stripped_description_best: "Neural oscillations in cortical networks.",
      identifiers_unified: {
        md5: ["003ae617fbaba357b52f2f0c2b6a21dd"],
        isbn10: ["0195301064"],
        isbn13: ["9780195301069"],
        doi: [],
        ol: ["OL17930648M"],
      },
    },
  },
};

function asPlainObject(value: unknown): object | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : undefined;
}

function projectSource(
  source: unknown,
  requested: readonly (readonly string[])[],
): unknown {
  const record = asPlainObject(source);
  if (record === undefined) return undefined;
  const projected: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    const value: unknown = Reflect.get(record, key);
    const below = requested
      .filter((path) => path[0] === key)
      .map((path) => path.slice(1));
    if (below.length === 0) continue;
    const kept = below.some((path) => path.length === 0)
      ? value
      : projectSource(value, below);
    if (kept !== undefined) projected[key] = kept;
  }
  return projected;
}

function requestedSource(body: unknown): readonly string[] {
  const record = asPlainObject(body);
  const raw: unknown =
    record === undefined ? undefined : Reflect.get(record, "_source");
  return Array.isArray(raw) ? raw.map(String) : [];
}

function projectHit(body: unknown): object {
  return {
    ...sampleHit,
    _source: projectSource(
      sampleHit._source,
      requestedSource(body).map((dotted) => dotted.split(".")),
    ),
  };
}

describe("catalog index search and record commands", () => {
  test("a comma list of formats filters on any of them, trimmed and lower-cased", async () => {
    let seenBody: unknown;
    const server = startIndexServer(async (request) => {
      seenBody = await request.json();
      return Response.json({
        took: 3,
        hits: { total: { value: 0, relation: "eq" }, hits: [] },
      });
    });
    const cli = createLibraryCli({ env: {}, indexOrigin: server.url.origin });
    await runInProcess(
      cli.contract,
      cli.setup,
    )([
      "search",
      "Breath",
      "--language",
      "en",
      "--extension",
      " EPUB, pdf ",
      "--json",
    ]);
    expect(
      seenBody,
      "rerun: bun test packages/the-world-library/tests/catalog-search.test.ts",
    ).toMatchObject({
      query: {
        bool: {
          filter: [
            {
              term: {
                "search_only_fields.search_most_likely_language_code": "en",
              },
            },
            {
              terms: {
                "search_only_fields.search_extension": ["epub", "pdf"],
              },
            },
          ],
        },
      },
    });
  });

  test("the search tool accepts a format list and refuses loose spacing", () => {
    const search = mcpCatalogServer.find(
      (tool) => tool.name === "search_catalog",
    );
    const pattern = new RegExp(
      String(
        Reflect.get(
          Reflect.get(
            Reflect.get(search?.inputSchema ?? {}, "properties"),
            "extension",
          ),
          "pattern",
        ),
      ),
    );
    expect(
      ["pdf", "epub,pdf", "epub pdf", "epub,"].map((value) =>
        pattern.test(value),
      ),
      "rerun: bun test packages/the-world-library/tests/catalog-search.test.ts",
    ).toEqual([true, true, false, false]);
  });

  test("queries Elasticsearch with filters and projects compact normalized metadata", async () => {
    let seenPath = "";
    let seenBody: unknown;
    const server = startIndexServer(async (request) => {
      seenPath = new URL(request.url).pathname;
      seenBody = await request.json();
      return Response.json({
        took: 12,
        hits: {
          total: { value: 1000, relation: "gte" },
          hits: [projectHit(seenBody)],
        },
      });
    });

    const cli = createLibraryCli({
      env: {},
      indexOrigin: server.url.origin,
    });
    const ran = await runInProcess(
      cli.contract,
      cli.setup,
    )([
      "search",
      "Rhythms of the brain",
      "--language",
      "en",
      "--extension",
      "pdf",
      "--content-type",
      "book_nonfiction",
      "--year-from",
      "2000",
      "--year-to",
      "2010",
      "--limit",
      "5",
      "--offset",
      "2",
      "--json",
    ]);

    expect(ran.kind).toBe("envelope");
    if (ran.kind !== "envelope") return;
    expect(seenPath).toBe("/aarecords__*/_search");
    expect(seenBody).toMatchObject({
      from: 2,
      size: 5,
      track_total_hits: 1000,
      _source: [
        "id",
        "file_unified_data.title_best",
        "file_unified_data.author_best",
        "file_unified_data.year_best",
        "file_unified_data.language_codes",
        "file_unified_data.extension_best",
        "file_unified_data.filesize_best",
        "file_unified_data.content_type_best",
        "file_unified_data.identifiers_unified.md5",
        "file_unified_data.publisher_best",
        "file_unified_data.identifiers_unified.goodreads",
        "file_unified_data.classifications_unified.oclc_holdings",
      ],
      query: {
        bool: {
          filter: [
            {
              term: {
                "search_only_fields.search_most_likely_language_code": "en",
              },
            },
            { term: { "search_only_fields.search_extension": "pdf" } },
            {
              term: {
                "search_only_fields.search_content_type": "book_nonfiction",
              },
            },
            {
              range: {
                "search_only_fields.search_year": { gte: "2000", lte: "2010" },
              },
            },
          ],
        },
      },
    });
    expect(ran.envelope.result).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_UNCHANGED",
    });
    expect(ran.envelope.message).toBe(
      "Found 1000 or more record(s), returning 1.",
    );
    expect(ran.envelope.result.data).toEqual({
      query: "Rhythms of the brain",
      total: 1000,
      total_relation: "gte",
      took_ms: 12,
      limit: 5,
      offset: 2,
      results: [
        {
          id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
          md5: "003ae617fbaba357b52f2f0c2b6a21dd",
          title: "Rhythms of the brain",
          author: "Gyorgy Buzsaki",
          year: "2006",
          languages: ["en"],
          extension: "pdf",
          filesize_bytes: 5692773,
          content_type: "book_nonfiction",
          score: 14.76,
        },
      ],
    });
  });

  test("reports an exact total when the index counted every match", async () => {
    const server = startIndexServer(() =>
      Response.json({
        took: 3,
        hits: { total: { value: 145, relation: "eq" }, hits: [] },
      }),
    );
    const cli = createLibraryCli({
      env: {},
      indexOrigin: server.url.origin,
    });
    const ran = await runInProcess(
      cli.contract,
      cli.setup,
    )(["search", "brain", "--json"]);
    expect(ran.kind).toBe("envelope");
    if (ran.kind !== "envelope") return;
    expect(ran.envelope.message).toBe("Found 145 record(s), returning 0.");
    expect(ran.envelope.result).toMatchObject({
      data: { total: 145, total_relation: "eq" },
    });
  });

  test("refuses invalid year range and oversized index responses", async () => {
    const server = startIndexServer(
      () =>
        new Response(JSON.stringify({ hits: { hits: [sampleHit] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    const cli = createLibraryCli({
      env: {},
      indexOrigin: server.url.origin,
      maxIndexResponseBytes: 32,
    });
    const badRange = await runInProcess(
      cli.contract,
      cli.setup,
    )([
      "search",
      "brain",
      "--year-from",
      "2020",
      "--year-to",
      "2010",
      "--json",
    ]);
    expect(badRange.kind).toBe("envelope");
    if (badRange.kind !== "envelope") return;
    expect(badRange.envelope.result.causeCode).toBe(
      "DOMAIN_LIBRARY_INVALID_INPUT",
    );

    const oversized = await runInProcess(
      cli.contract,
      cli.setup,
    )(["search", "brain", "--json"]);
    expect(oversized.kind).toBe("envelope");
    if (oversized.kind !== "envelope") return;
    expect(oversized.envelope.result.causeCode).toBe(
      "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
    );
  });

  test("reads one catalog record by identifier and reports missing records cleanly", async () => {
    const seenSources: Array<readonly string[]> = [];
    const server = startIndexServer(async (request) => {
      const text = await request.text();
      seenSources.push(requestedSource(JSON.parse(text)));
      if (text.includes("md5:003ae617fbaba357b52f2f0c2b6a21dd")) {
        return Response.json({
          hits: { total: { value: 1 }, hits: [sampleHit] },
        });
      }
      return Response.json({ hits: { total: { value: 0 }, hits: [] } });
    });

    const cli = createLibraryCli({
      env: {},
      indexOrigin: server.url.origin,
    });
    const found = await runInProcess(
      cli.contract,
      cli.setup,
    )(["record", "md5:003ae617fbaba357b52f2f0c2b6a21dd", "--json"]);
    expect(found.kind).toBe("envelope");
    if (found.kind !== "envelope") return;
    expect(found.envelope.result).toMatchObject({
      exitCode: 0,
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        record: {
          id: "md5:003ae617fbaba357b52f2f0c2b6a21dd",
          title: "Rhythms of the brain",
          publisher: "Oxford University Press, USA",
          description: "Neural oscillations in cortical networks.",
          identifiers: { isbn13: ["9780195301069"] },
        },
      },
    });
    expect(seenSources[0]).toEqual(["id", "file_unified_data"]);

    const missing = await runInProcess(
      cli.contract,
      cli.setup,
    )(["record", "md5:ffffffffffffffffffffffffffffffff", "--json"]);
    expect(missing.kind).toBe("envelope");
    if (missing.kind !== "envelope") return;
    expect(missing.envelope.result.causeCode).toBe(
      "DOMAIN_LIBRARY_RECORD_NOT_FOUND",
    );
  });
});
