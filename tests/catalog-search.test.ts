import { afterEach, describe, expect, test } from "bun:test";
import { runInProcess } from "agent-cli-kernel";
import { createLibraryCli } from "../src/commands.ts";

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

describe("catalog index search and record commands", () => {
  test("queries Elasticsearch with filters and projects compact normalized metadata", async () => {
    let seenPath = "";
    let seenBody: unknown;
    const server = startIndexServer(async (request) => {
      seenPath = new URL(request.url).pathname;
      seenBody = await request.json();
      return Response.json({
        took: 12,
        hits: {
          total: { value: 145, relation: "eq" },
          hits: [sampleHit],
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
      _source: ["id", "file_unified_data"],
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
      data: {
        query: "Rhythms of the brain",
        total: 145,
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
            extension: "pdf",
            filesize_bytes: 5692773,
            identifiers: {
              isbn10: ["0195301064"],
              isbn13: ["9780195301069"],
              open_library: ["OL17930648M"],
            },
          },
        ],
      },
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
    const server = startIndexServer(async (request) => {
      const text = await request.text();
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
        },
      },
    });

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
