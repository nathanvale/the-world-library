import { afterEach, describe, expect, test } from "bun:test";
import { runInProcess } from "agent-cli-kernel";
import type { CatalogRecord } from "../src/catalog-record.ts";
import { createLibraryCli } from "../src/commands.ts";
import { runMcpRequest } from "../src/mcp-server.ts";
import { rankCatalogRecords } from "../src/search-ranking.ts";

const rerun =
  "rerun: bun test packages/the-world-library/tests/search-ranking.test.ts";

type Book = {
  readonly title: string;
  readonly author?: string;
  readonly publisher?: string;
  readonly filesizeBytes?: number;
  readonly goodreads?: readonly string[];
  readonly libraryHoldings?: number;
};

function record(id: string, book: Book): CatalogRecord {
  return {
    id,
    md5: null,
    title: book.title,
    author: book.author ?? "",
    publisher: book.publisher ?? "",
    edition: "",
    year: null,
    languages: [],
    extension: null,
    filesizeBytes: book.filesizeBytes ?? 5_000_000,
    contentType: null,
    description: "",
    identifiers: {
      isbn10: [],
      isbn13: [],
      doi: [],
      openLibrary: [],
      goodreads: book.goodreads ?? [],
    },
    libraryHoldings: book.libraryHoldings ?? 0,
    score: null,
  };
}

const stuffedNotebook: Book = {
  title: "Gratitude Journal for Kids: Children happiness notebook",
  author: "The Gentle Notebook",
  publisher: "Independently Published",
};

function idsOf(records: readonly CatalogRecord[]): string[] {
  return records.map((each) => each.id);
}

describe("filler-last Search Ranking", () => {
  test("moves a Work with two filler signs below every other result, each group in its own order", () => {
    const ranked = rankCatalogRecords(
      [
        record("a", stuffedNotebook),
        record("b", {
          title: "The Whole-Brain Child",
          author: "Daniel Siegel",
        }),
        record("c", {
          title: "Summary of Atomic Habits",
          publisher: "Independently Published",
        }),
        record("d", { title: "Raising Kids", author: "Ann Lee" }),
      ],
      "filler-last",
    );
    expect(idsOf(ranked), rerun).toEqual(["b", "d", "a", "c"]);
  });

  test("keeps plain relevance order when the ranking is plain", () => {
    const records = [
      record("a", stuffedNotebook),
      record("b", { title: "The Whole-Brain Child" }),
    ];
    expect(idsOf(rankCatalogRecords(records, "plain")), rerun).toEqual([
      "a",
      "b",
    ]);
  });

  test("no publisher and a file under 1 MB is a filler sign", () => {
    const stuffed = {
      title: "Keto Diet: keto recipes cookbook",
      author: "Jo Roe",
    };
    const ranked = rankCatalogRecords(
      [
        record("small", { ...stuffed, filesizeBytes: 999_999 }),
        record("at-bound", {
          ...stuffed,
          title: "Paleo Diet: paleo recipes cookbook",
          filesizeBytes: 1_000_000,
        }),
        record("real", { title: "Salt Fat Acid Heat" }),
      ],
      "filler-last",
    );
    expect(idsOf(ranked), rerun).toEqual(["at-bound", "real", "small"]);
  });

  test("a single filler sign is not enough", () => {
    const ranked = rankCatalogRecords(
      [
        record("a", {
          title: "Python Programming",
          publisher: "Independently Published",
        }),
        record("b", { title: "Fluent Python" }),
      ],
      "filler-last",
    );
    expect(idsOf(ranked), rerun).toEqual(["a", "b"]);
  });

  test("a Goodreads id or library holdings saves an Edition that looks like filler", () => {
    const ranked = rankCatalogRecords(
      [
        record("goodreads", {
          ...stuffedNotebook,
          title: "Dream Journal: dream diary notebook",
          goodreads: ["123"],
        }),
        record("holdings", {
          ...stuffedNotebook,
          title: "Travel Journal: travel log notebook",
          libraryHoldings: 4,
        }),
        record("bare", stuffedNotebook),
        record("real", { title: "The Whole-Brain Child" }),
      ],
      "filler-last",
    );
    expect(idsOf(ranked), rerun).toEqual([
      "goodreads",
      "holdings",
      "real",
      "bare",
    ]);
  });

  test("one saved Edition keeps every Edition of its Work in place", () => {
    const ranked = rankCatalogRecords(
      [
        record("pdf", stuffedNotebook),
        record("other", { title: "The Whole-Brain Child" }),
        record("epub", { ...stuffedNotebook, libraryHoldings: 2 }),
      ],
      "filler-last",
    );
    expect(idsOf(ranked), rerun).toEqual(["pdf", "other", "epub"]);
  });

  test("ranks only the first 100 results and leaves the rest in place", () => {
    const records = [
      record("filler", stuffedNotebook),
      ...Array.from({ length: 99 }, (_, index) =>
        record(`real-${String(index)}`, {
          title: `Real Book ${String(index)}`,
        }),
      ),
      record("late-filler", { ...stuffedNotebook, title: "Diary: diary log" }),
      record("late-real", { title: "Late Real Book" }),
    ];
    const ranked = idsOf(rankCatalogRecords(records, "filler-last"));
    expect(ranked.slice(98), rerun).toEqual([
      "real-98",
      "filler",
      "late-filler",
      "late-real",
    ]);
  });
});

const activeServers: Array<{ stop(closeActiveConnections?: boolean): void }> =
  [];

afterEach(() => {
  while (activeServers.length > 0) activeServers.pop()?.stop(true);
});

function hit(id: string, book: Book): object {
  return {
    _id: id,
    _score: 1,
    _source: {
      id,
      file_unified_data: {
        title_best: book.title,
        author_best: book.author ?? "",
        publisher_best: book.publisher ?? "",
        filesize_best: book.filesizeBytes ?? 5_000_000,
        identifiers_unified: { goodreads: book.goodreads ?? [] },
        classifications_unified: {
          oclc_holdings: [String(book.libraryHoldings ?? 0)],
        },
      },
    },
  };
}

const windowHits = [
  hit("md5:filler", stuffedNotebook),
  ...Array.from({ length: 99 }, (_, index) =>
    hit(`md5:real-${String(index)}`, { title: `Real Book ${String(index)}` }),
  ),
  hit("md5:late-filler", { ...stuffedNotebook, title: "Diary: diary log" }),
  hit("md5:late-real", { title: "Late Real Book" }),
];

function startIndex(seen: unknown[]) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const body: unknown = await request.json();
      seen.push(body);
      const from = Number(Reflect.get(Object(body), "from"));
      const size = Number(Reflect.get(Object(body), "size"));
      return Response.json({
        took: 2,
        hits: {
          total: { value: 1000, relation: "gte" },
          hits: windowHits.slice(from, from + size),
        },
      });
    },
  });
  activeServers.push(server);
  return server;
}

async function searchIds(args: readonly string[], seen: unknown[]) {
  const server = startIndex(seen);
  const cli = createLibraryCli({ env: {}, indexOrigin: server.url.origin });
  const ran = await runInProcess(
    cli.contract,
    cli.setup,
  )(["search", "gratitude", ...args, "--json"]);
  if (ran.kind !== "envelope") throw new Error(`no envelope: ${ran.kind}`);
  const reply: unknown = ran.envelope.result.data;
  const data = typeof reply === "object" && reply !== null ? reply : {};
  const results: unknown = Reflect.get(data, "results");
  return {
    causeCode: ran.envelope.result.causeCode,
    message: ran.envelope.message,
    ids: Array.isArray(results)
      ? results.map((each) => String(Reflect.get(Object(each), "id")))
      : [],
    offset: Number(Reflect.get(data, "offset")),
    limit: Number(Reflect.get(data, "limit")),
  };
}

describe("search --ranking", () => {
  test("filler-last reads the first 100 results and returns the asked page of the ranked order", async () => {
    const seen: unknown[] = [];
    const ranked = await searchIds(
      ["--ranking", "filler-last", "--offset", "97", "--limit", "5"],
      seen,
    );
    expect(seen, rerun).toMatchObject([{ from: 0, size: 102 }]);
    expect(ranked, rerun).toMatchObject({
      causeCode: "SUCCESS_UNCHANGED",
      ids: [
        "md5:real-97",
        "md5:real-98",
        "md5:filler",
        "md5:late-filler",
        "md5:late-real",
      ],
      offset: 97,
      limit: 5,
    });
  });

  test("plain is the default and asks the index for the page itself", async () => {
    const seen: unknown[] = [];
    const plain = await searchIds(["--limit", "2"], seen);
    expect(seen, rerun).toMatchObject([{ from: 0, size: 2 }]);
    expect(plain.ids, rerun).toEqual(["md5:filler", "md5:real-0"]);
  });

  test("filler-last past the first 100 results pages plainly", async () => {
    const seen: unknown[] = [];
    const page = await searchIds(
      ["--ranking", "filler-last", "--offset", "100", "--limit", "5"],
      seen,
    );
    expect(seen, rerun).toMatchObject([{ from: 100, size: 5 }]);
    expect(page.ids, rerun).toEqual(["md5:late-filler", "md5:late-real"]);
  });

  test("refuses an unknown ranking", async () => {
    const seen: unknown[] = [];
    const refused = await searchIds(["--ranking", "newest"], seen);
    expect(refused.causeCode, rerun).not.toBe("SUCCESS_UNCHANGED");
    expect(seen, rerun).toEqual([]);
  });

  test("the MCP search tool takes the same ranking and refuses an unknown one", async () => {
    const seen: unknown[] = [];
    const index = startIndex(seen);
    const call = async (ranking: string) =>
      runMcpRequest(
        new Request("http://127.0.0.1/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
              name: "search_catalog",
              arguments: { query: "gratitude", limit: 2, ranking },
            },
          }),
        }),
        { env: {}, indexOrigin: index.url.origin },
      ).then((response) => response.json());
    expect(await call("filler-last"), rerun).toMatchObject({
      result: {
        isError: false,
        structuredContent: {
          results: [{ id: "md5:real-0" }, { id: "md5:real-1" }],
        },
      },
    });
    expect(await call("newest"), rerun).toMatchObject({
      result: { isError: true },
    });
    expect(seen, rerun).toMatchObject([{ from: 0, size: 100 }]);
  });
});
