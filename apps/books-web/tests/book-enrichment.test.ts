import { describe, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { enrichmentRequest } from "../src/book-enrichment.server";
import {
  day,
  first,
  reeves,
  startsAt,
  wellRated,
  worldOf,
} from "./support/enrichment-world";
import { testFolder } from "./support/test-folder";

const rerun = "rerun: bun test apps/books-web/tests/book-enrichment.test.ts";

describe("what a work's enrichment holds", () => {
  test("the catalogue's description, cleaned, and the work's rating with its count", async () => {
    const { enrich, asked } = await worldOf({
      records: { [first]: reeves },
      answers: { "/works/OL28107349W/ratings.json": wellRated },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    });
    expect(enrichment, rerun).toEqual({
      description:
        "“A landmark” — David Brooks Real, practical solutions for boys and men who are struggling.".replace(
          /[“”]/g,
          '"',
        ),
      rating: { average: 4.2, count: 1108 },
    });
    expect(asked, rerun).toEqual(["/works/OL28107349W/ratings.json"]);
  });

  test("a rating from fewer than ten readers is left out", async () => {
    const { enrich } = await worldOf({
      records: { [first]: reeves },
      answers: {
        "/works/OL28107349W/ratings.json": {
          summary: { average: 5, count: 9 },
        },
      },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    });
    expect(enrichment.rating, rerun).toBeNull();
  });

  const ratedWith = async (summary: { average: number; count: number }) => {
    const { enrich } = await worldOf({
      records: { [first]: reeves },
      answers: { "/works/OL28107349W/ratings.json": { summary } },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    });
    return enrichment.rating;
  };

  test("a rating from exactly ten readers is shown", async () => {
    expect(await ratedWith({ average: 3.96, count: 10 }), rerun).toEqual({
      average: 4,
      count: 10,
    });
  });

  test("a top rating of five is shown", async () => {
    expect(await ratedWith({ average: 5, count: 1108 }), rerun).toEqual({
      average: 5,
      count: 1108,
    });
  });

  test("a rating above five is left out", async () => {
    expect(await ratedWith({ average: 5.5, count: 1108 }), rerun).toBeNull();
  });

  test("a rating of zero is left out", async () => {
    expect(await ratedWith({ average: 0, count: 1108 }), rerun).toBeNull();
  });

  test("an Open Library description given as plain text is used too", async () => {
    const { enrich } = await worldOf({
      records: {
        [first]: { record: { identifiers: { open_library: ["OL501810W"] } } },
      },
      answers: {
        "/works/OL501810W.json": {
          description:
            "Two boys on a wild coast learn to surf, and to scare themselves, under an older man's eye.",
        },
      },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Breath",
      author: "Tim Winton",
    });
    expect(enrichment.description, rerun).toBe(
      "Two boys on a wild coast learn to surf, and to scare themselves, under an older man's eye.",
    );
  });

  test("with no description in the catalogue, the Open Library work's description is used", async () => {
    const { enrich } = await worldOf({
      records: {
        [first]: {
          record: {
            description: "",
            identifiers: { open_library: ["OL501810W"] },
          },
        },
      },
      answers: {
        "/works/OL501810W.json": {
          description: {
            value:
              "When a paramedic on a late shift comes across a dead teenager, it brings back memories.",
          },
        },
        "/works/OL501810W/ratings.json": wellRated,
      },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Breath",
      author: "Tim Winton",
    });
    expect(enrichment.description, rerun).toBe(
      "When a paramedic on a late shift comes across a dead teenager, it brings back memories.",
    );
  });
});

describe("how a work without an Open Library key is found by title", () => {
  const search =
    "/search.json?title=Breath&author=Tim+Winton&limit=3&fields=key%2Ctitle%2Cauthor_name";

  test("the same title by an author of the same surname is a confident match", async () => {
    const { enrich, asked } = await worldOf({
      records: { [first]: { record: { identifiers: {} } } },
      answers: {
        [search]: {
          docs: [
            {
              key: "/works/OL501810W",
              title: "Breath",
              author_name: ["Tim Winton"],
            },
          ],
        },
        "/works/OL501810W/ratings.json": wellRated,
      },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Breath",
      author: "Tim Winton",
    });
    expect(enrichment.rating, rerun).toEqual({ average: 4.2, count: 1108 });
    expect(asked, rerun).toContain("/works/OL501810W/ratings.json");
  });

  test("the same title by another author is not used", async () => {
    const { enrich, asked } = await worldOf({
      records: { [first]: { record: { identifiers: {} } } },
      answers: {
        [search]: {
          docs: [
            {
              key: "/works/OL1W",
              title: "Breath",
              author_name: ["James Nestor"],
            },
          ],
        },
      },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Breath",
      author: "Tim Winton",
    });
    expect(enrichment, rerun).toEqual({ description: null, rating: null });
    expect(asked, rerun).toEqual([search]);
  });

  test("another title by the same author is not used", async () => {
    const { enrich } = await worldOf({
      records: { [first]: { record: { identifiers: {} } } },
      answers: {
        [search]: {
          docs: [
            {
              key: "/works/OL2W",
              title: "Breath of Life",
              author_name: ["Tim Winton"],
            },
          ],
        },
        "/works/OL2W/ratings.json": wellRated,
      },
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Breath",
      author: "Tim Winton",
    });
    expect(enrichment.rating, rerun).toBeNull();
  });
});

describe("how enrichment is kept and refreshed", () => {
  test("Open Library is asked at most once a second", async () => {
    const { enrich, waited } = await worldOf({
      records: {
        [first]: { record: { identifiers: { open_library: ["OL501810W"] } } },
      },
      answers: {
        "/works/OL501810W.json": {},
        "/works/OL501810W/ratings.json": wellRated,
      },
    });
    await enrich({ editions: [first], title: "Breath", author: "Tim Winton" });
    expect(waited, rerun).toEqual([1000]);
  });

  test("a saved enrichment under 30 days old is served without asking anyone", async () => {
    const folder = testFolder("books-web-enrichment-");
    const saved = {
      description: "Saved words about the book and its story.",
      rating: null,
    };
    await writeFile(
      join(folder, `${first}.json`),
      JSON.stringify({ savedAt: startsAt - 29 * day, enrichment: saved }),
    );
    const { enrich, asked, looked } = await worldOf({
      records: { [first]: reeves },
      answers: {},
      folder,
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    });
    expect([enrichment, asked, looked], rerun).toEqual([saved, [], []]);
  });

  test("a saved copy whose rating is not a rating is gathered again, not served", async () => {
    const folder = testFolder("books-web-enrichment-");
    await writeFile(
      join(folder, `${first}.json`),
      JSON.stringify({
        savedAt: startsAt - day,
        enrichment: { description: null, rating: "4.2 stars" },
      }),
    );
    const { enrich } = await worldOf({
      records: { [first]: reeves },
      answers: { "/works/OL28107349W/ratings.json": wellRated },
      folder,
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    });
    expect(enrichment.rating, rerun).toEqual({ average: 4.2, count: 1108 });
  });

  test("a saved copy whose description is not text is gathered again, not served", async () => {
    const folder = testFolder("books-web-enrichment-");
    await writeFile(
      join(folder, `${first}.json`),
      JSON.stringify({
        savedAt: startsAt - day,
        enrichment: { description: 42, rating: null },
      }),
    );
    const { enrich } = await worldOf({
      records: { [first]: reeves },
      answers: { "/works/OL28107349W/ratings.json": wellRated },
      folder,
    });
    const enrichment = await enrich({
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    });
    expect(enrichment.rating, rerun).toEqual({ average: 4.2, count: 1108 });
  });

  test("an older one is served at once and refreshed behind it", async () => {
    const folder = testFolder("books-web-enrichment-");
    const saved = {
      description: "Old words about the book and its story.",
      rating: null,
    };
    const path = join(folder, `${first}.json`);
    await writeFile(
      path,
      JSON.stringify({ savedAt: startsAt - 31 * day, enrichment: saved }),
    );
    const { enrich, written } = await worldOf({
      records: { [first]: reeves },
      answers: { "/works/OL28107349W/ratings.json": wellRated },
      folder,
    });
    const request = {
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    };
    const served = await enrich(request);
    expect(served, rerun).toEqual(saved);
    await written;
    const rewritten: unknown = JSON.parse(await readFile(path, "utf8"));
    expect(rewritten, rerun).toMatchObject({
      enrichment: { rating: { average: 4.2, count: 1108 } },
    });
  });
});

describe("a lookup that fails", () => {
  test("keeps what it found, is not saved, and is asked again next time", async () => {
    const { enrich, asked, folder } = await worldOf({
      records: { [first]: reeves },
      answers: {},
    });
    const request = {
      editions: [first],
      title: "Of Boys and Men",
      author: "Richard Reeves",
    };
    const once = await enrich(request);
    await enrich(request);
    expect(once.description?.startsWith('"A landmark"'), rerun).toBe(true);
    expect(await Bun.file(join(folder, `${first}.json`)).exists(), rerun).toBe(
      false,
    );
    expect(asked, rerun).toEqual([
      "/works/OL28107349W/ratings.json",
      "/works/OL28107349W/ratings.json",
    ]);
  });
});

describe("which enrichment requests are refused", () => {
  test("each condition alone refuses the request", () => {
    const good = { editions: [first], title: "Breath", author: "Tim Winton" };
    const refused = [
      { ...good, editions: [] },
      { ...good, editions: ["not-an-md5"] },
      { ...good, editions: [first, first, first, first, first] },
      { ...good, title: 7 },
      { ...good, author: "a".repeat(201) },
    ].map((each) => {
      try {
        enrichmentRequest(each);
        return "accepted";
      } catch (error) {
        return error instanceof Error ? error.message : "thrown";
      }
    });
    expect(enrichmentRequest(good), rerun).toEqual(good);
    expect(refused, rerun).toEqual(Array(5).fill("Unknown book"));
  });
});
