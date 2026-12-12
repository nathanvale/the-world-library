import { describe, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  enrichmentRequest,
  createEnrichment,
} from "../src/book-enrichment.server";
import { testFolder } from "./support/test-folder";

const rerun = "rerun: bun test apps/books-web/tests/book-enrichment.test.ts";
const first = "04cefa6a0000000000000000000000aa";
const day = 24 * 60 * 60 * 1000;
const startsAt = 1_000_000_000;

type World = {
  readonly records: Readonly<Record<string, unknown>>;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly folder?: string;
};

async function worldOf(world: World) {
  const folder = world.folder ?? testFolder("books-web-enrichment-");
  const asked: string[] = [];
  const looked: string[] = [];
  const waited: number[] = [];
  let wrote: () => void = () => undefined;
  const written = new Promise<void>((resolve) => {
    wrote = resolve;
  });
  let clock = startsAt;
  const settings = {
    folder,
    record: (md5: string) => {
      looked.push(md5);
      return Promise.resolve(world.records[md5]);
    },
    fetch: (url: string) => {
      asked.push(url.replace("https://openlibrary.org", ""));
      const answer = world.answers[url.replace("https://openlibrary.org", "")];
      return Promise.resolve(
        answer === undefined
          ? new Response("missing", { status: 404 })
          : Response.json(answer),
      );
    },
    now: () => clock,
    wait: (milliseconds: number) => {
      waited.push(milliseconds);
      clock += milliseconds;
      return Promise.resolve();
    },
    write: async (path: string, text: string) => {
      await Bun.write(path, text);
      wrote();
    },
  };
  return {
    folder,
    asked,
    looked,
    waited,
    settings,
    written,
    enrich: createEnrichment(settings),
  };
}

const reeves = {
  record: {
    description:
      "&quot;A landmark&quot; &mdash; David Brooks<br>Real, <b>practical</b> solutions for boys and men who are struggling.",
    identifiers: { open_library: ["OL38470624M", "OL28107349W"] },
  },
};

const wellRated = { summary: { average: 4.2256, count: 1108 } };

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

describe("which catalogue descriptions are worth showing", () => {
  const story =
    "A funny and tender memoir about the rules boys are taught, and what it costs to follow them.";
  const shown = async (description: string, title = "") => {
    const { enrich } = await worldOf({
      records: { [first]: { record: { description, identifiers: {} } } },
      answers: {},
    });
    const enrichment = await enrich({ editions: [first], title, author: "" });
    return enrichment.description;
  };

  const longTitle =
    "How not to be a boy: rules for being a man: don't cry, love sports, play rough, drink beer, don't talk about feelings";

  test("a sentence about the book is shown", async () => {
    expect(await shown(story), rerun).toBe(story);
  });

  test("a sentence about the book is shown beside its own long title", async () => {
    expect(await shown(story, longTitle), rerun).toBe(story);
  });

  test("a sentence of exactly twelve words is shown", async () => {
    const twelve =
      "She walks the coast road home each night and counts the waves.";
    expect(await shown(twelve), rerun).toBe(twelve);
  });

  test("a sentence of eleven words is not", async () => {
    expect(
      await shown(
        "She walks the coast road home every night counting the waves.",
      ),
      rerun,
    ).toBeNull();
  });

  test("one dash pair inside a sentence is shown", async () => {
    const aside =
      "Galloway on money -- and on what fathers owe their sons, told plainly and warmly.";
    expect(await shown(aside), rerun).toBe(aside);
  });

  test("a table of contents is not", async () => {
    expect(
      await shown(
        "Boys can't get enough of Dad -- Boys aren't shy -- Boys love sport -- Boys are brave -- Boys don't cry.",
      ),
      rerun,
    ).toBeNull();
  });

  test("a shelf note is not", async () => {
    expect(
      await shown(
        "1 volume (large print) ; 24 cm. Don't cry; love sport; play rough; drink beer; don't talk about feelings.",
      ),
      rerun,
    ).toBeNull();
  });

  test("the book's own long title said again is not", async () => {
    expect(
      await shown(
        "Rules for being a man: don't cry, love sport, play rough, drink beer, don't talk about feelings. A memoir.",
        longTitle,
      ),
      rerun,
    ).toBeNull();
  });

  test("a subtitle with no sentence is not", async () => {
    expect(
      await shown(
        "Rules For Being A Man: Don't Cry Love Sport Play Rough Drink Beer Don't Talk About Feelings",
      ),
      rerun,
    ).toBeNull();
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
