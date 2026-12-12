import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type CoverSettings,
  bookCover,
  coverLinks,
  coverRequest,
  coverResponse,
  searchCoverLink,
} from "../src/book-cover.server";
import { testFolder } from "./support/test-folder";

const rerun = "rerun: bun test apps/books-web/tests/book-cover.test.ts";
const first = "a".repeat(32);
const second = "b".repeat(32);
const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const isbn = "9780312428396";
const withIsbn = { identifiers: { isbn13: [isbn] } };
const isbnLink = `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
const googleLink = `https://books.google.com/books/content?vid=ISBN${isbn}&printsec=frontcover&img=1&zoom=1&fife=w480-h720`;
const searchLink =
  "https://openlibrary.org/search.json?title=Breath&author=Tim+Winton&limit=5&fields=title%2Ccover_i";
const searchedLink =
  "https://covers.openlibrary.org/b/id/8231856-M.jpg?default=false";
const found = {
  docs: [{ title: "Breath" }, { title: "Breath", cover_i: 8231856 }],
};

type Reply = {
  readonly status: number;
  readonly bytes?: Uint8Array<ArrayBuffer>;
  readonly json?: unknown;
};

function library(
  records: Readonly<Record<string, unknown>>,
  replies: Readonly<Record<string, Reply>>,
) {
  const asked: string[] = [];
  const settings: CoverSettings = {
    folder: join(testFolder("books-web-cover-"), "covers"),
    record: (md5) => Promise.resolve(records[md5]),
    fetch: (url) => {
      asked.push(url);
      const reply = replies[url] ?? { status: 404 };
      return Promise.resolve(
        reply.json === undefined
          ? new Response(reply.bytes ?? null, { status: reply.status })
          : Response.json(reply.json, { status: reply.status }),
      );
    },
  };
  return { settings, asked };
}

function wanted(editions: readonly string[]) {
  return { editions, title: "Breath", author: "Tim Winton" };
}

async function bytesAt(path: string | null): Promise<number[] | null> {
  return path === null ? null : [...(await Bun.file(path).bytes())];
}

describe("which covers a request may ask for", () => {
  const named = { title: "Breath", author: "Tim Winton" };

  test("one edition, or up to four, with the work's title and author", () => {
    const also = [second, "c".repeat(32), "d".repeat(32)].join(",");
    expect(
      [
        coverRequest(first, new URLSearchParams(named)),
        coverRequest(first, new URLSearchParams({ ...named, also })),
        coverRequest(first, new URLSearchParams()),
      ],
      rerun,
    ).toEqual([
      { editions: [first], ...named },
      { editions: [first, ...also.split(",")], ...named },
      { editions: [first], title: "", author: "" },
    ]);
  });

  test("a fifth edition is refused", () => {
    const also = [second, second, second, second].join(",");
    expect(
      coverRequest(first, new URLSearchParams({ also })),
      rerun,
    ).toBeNull();
  });

  test("anything that is not a checksum is refused", () => {
    expect(
      [
        coverRequest("../secrets", new URLSearchParams()),
        coverRequest(first, new URLSearchParams({ also: "../secrets" })),
        coverRequest(first.toUpperCase(), new URLSearchParams()),
      ],
      rerun,
    ).toEqual([null, null, null]);
  });

  test("a title or author longer than 200 letters is refused", () => {
    const long = "x".repeat(201);
    expect(
      [
        coverRequest(first, new URLSearchParams({ title: long })),
        coverRequest(first, new URLSearchParams({ author: long })),
        coverRequest(first, new URLSearchParams({ title: "x".repeat(200) }))
          ?.title.length,
      ],
      rerun,
    ).toEqual([null, null, 200]);
  });
});

describe("where a record's cover might be", () => {
  test("its ISBNs, thirteen digits first, and only well-formed ones", () => {
    const record = {
      identifiers: {
        isbn10: ["031242839X", "../../etc"],
        isbn13: [isbn, "978-0-312", 9780312428396],
      },
    };
    expect(coverLinks(record), rerun).toEqual([
      isbnLink,
      "https://covers.openlibrary.org/b/isbn/031242839X-M.jpg?default=false",
    ]);
  });

  test("a record as the catalogue tool returns it, wrapped in record, still gives its ISBN link", () => {
    expect(coverLinks({ record: withIsbn }), rerun).toEqual([isbnLink]);
  });

  test("a record with no identifiers has nowhere to look", () => {
    expect([coverLinks({}), coverLinks(null)], rerun).toEqual([[], []]);
  });
});

describe("which searched book's cover is used", () => {
  test("the first book of the same title that has a cover", () => {
    expect(searchCoverLink(found, "Breath"), rerun).toBe(searchedLink);
  });

  test("a leading The or a subtitle on either side still matches", () => {
    const docs = [{ title: "The Riders: A Novel", cover_i: 7 }];
    expect(searchCoverLink({ docs }, "Riders"), rerun).toBe(
      "https://covers.openlibrary.org/b/id/7-M.jpg?default=false",
    );
  });

  test("a longer subtitle on their side still matches", () => {
    const docs = [
      { title: "Breath: the new science of a lost art", cover_i: 9 },
    ];
    expect(searchCoverLink({ docs }, "Breath"), rerun).toBe(
      "https://covers.openlibrary.org/b/id/9-M.jpg?default=false",
    );
  });

  test("a different book's cover is not borrowed", () => {
    const docs = [{ title: "Breathing Lessons", cover_i: 7 }];
    expect(searchCoverLink({ docs }, "Breath"), rerun).toBeNull();
  });

  test("a cover number that is not a whole positive number is ignored", () => {
    const docs = [
      { title: "Breath", cover_i: "../x" },
      { title: "Breath", cover_i: -1 },
      { title: "Breath", cover_i: 1.5 },
    ];
    expect(
      [searchCoverLink({ docs }, "Breath"), searchCoverLink(null, "Breath")],
      rerun,
    ).toEqual([null, null]);
  });
});

describe("fetching a work's cover", () => {
  test("the picture is saved and served from the Mini after that", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn },
      { [isbnLink]: { status: 200, bytes: picture } },
    );
    const fetched = await bytesAt(await bookCover(wanted([first]), settings));
    const again = await bytesAt(await bookCover(wanted([first]), settings));
    expect({ fetched, again, asked }, rerun).toEqual({
      fetched: [...picture],
      again: [...picture],
      asked: [isbnLink],
    });
  });

  test("a later edition's ISBN is tried when the first has none", async () => {
    const { settings } = library(
      { [first]: { identifiers: {} }, [second]: withIsbn },
      { [isbnLink]: { status: 200, bytes: picture } },
    );
    expect(
      await bytesAt(await bookCover(wanted([first, second]), settings)),
      rerun,
    ).toEqual([...picture]);
  });

  test("with no ISBN cover, the book is looked up by title and author", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn },
      {
        [searchLink]: { status: 200, json: found },
        [searchedLink]: { status: 200, bytes: picture },
      },
    );
    const fetched = await bytesAt(await bookCover(wanted([first]), settings));
    expect({ fetched, asked }, rerun).toEqual({
      fetched: [...picture],
      asked: [isbnLink, searchLink, searchedLink],
    });
  });

  test("a work with no title is not looked up by title", async () => {
    const { settings, asked } = library({ [first]: {} }, {});
    const fetched = await bookCover(
      { editions: [first], title: "", author: "Tim Winton" },
      settings,
    );
    expect({ fetched, asked }, rerun).toEqual({ fetched: null, asked: [] });
  });

  test("no cover anywhere is remembered, so it is not asked for again", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn },
      { [searchLink]: { status: 200, json: { docs: [] } } },
    );
    const fetched = [
      await bookCover(wanted([first]), settings),
      await bookCover(wanted([first]), settings),
    ];
    expect({ fetched, asked }, rerun).toEqual({
      fetched: [null, null],
      asked: [isbnLink, searchLink, googleLink],
    });
  });

  test("a cover host that is struggling is asked again next time", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn },
      {
        [isbnLink]: { status: 503 },
        [searchLink]: { status: 200, json: { docs: [] } },
      },
    );
    const fetched = [
      await bookCover(wanted([first]), settings),
      await bookCover(wanted([first]), settings),
    ];
    expect({ fetched, asks: asked.length }, rerun).toEqual({
      fetched: [null, null],
      asks: 6,
    });
  });

  test("a search that is struggling is asked again next time", async () => {
    const { settings, asked } = library(
      { [first]: {} },
      { [searchLink]: { status: 429 } },
    );
    const fetched = [
      await bookCover(wanted([first]), settings),
      await bookCover(wanted([first]), settings),
    ];
    expect({ fetched, asked }, rerun).toEqual({
      fetched: [null, null],
      asked: [searchLink, searchLink],
    });
  });

  test("a reply that is not a JPEG picture is not saved", async () => {
    const page = new TextEncoder().encode("<html>not a picture</html>");
    const { settings } = library(
      { [first]: withIsbn },
      {
        [isbnLink]: { status: 200, bytes: page },
        [searchLink]: { status: 200, json: { docs: [] } },
      },
    );
    const fetched = await bookCover(wanted([first]), settings);
    const saved = await readdir(settings.folder);
    expect({ fetched, saved }, rerun).toEqual({
      fetched: null,
      saved: [`${first}.none`],
    });
  });

  test("with nothing at Open Library, Google Books is asked by ISBN last", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn },
      {
        [searchLink]: { status: 200, json: { docs: [] } },
        [googleLink]: { status: 200, bytes: picture },
      },
    );
    const fetched = await bytesAt(await bookCover(wanted([first]), settings));
    expect({ fetched, asked }, rerun).toEqual({
      fetched: [...picture],
      asked: [isbnLink, searchLink, googleLink],
    });
  });

  test("Google's image-not-available picture is not saved as a cover", async () => {
    const placeholder = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10,
    ]);
    const { settings } = library(
      { [first]: withIsbn },
      {
        [searchLink]: { status: 200, json: { docs: [] } },
        [googleLink]: { status: 200, bytes: placeholder },
      },
    );
    const fetched = await bookCover(wanted([first]), settings);
    const saved = await readdir(settings.folder);
    expect({ fetched, saved }, rerun).toEqual({
      fetched: null,
      saved: [`${first}.none`],
    });
  });

  test("Google Books struggling means the work is asked again next time", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn },
      {
        [searchLink]: { status: 200, json: { docs: [] } },
        [googleLink]: { status: 429 },
      },
    );
    await bookCover(wanted([first]), settings);
    await bookCover(wanted([first]), settings);
    expect(asked.filter((link) => link === googleLink).length, rerun).toBe(2);
  });

  test("editions that share an ISBN ask for its cover once", async () => {
    const { settings, asked } = library(
      { [first]: withIsbn, [second]: withIsbn },
      { [searchLink]: { status: 200, json: { docs: [] } } },
    );
    await bookCover(wanted([first, second]), settings);
    expect(asked, rerun).toEqual([isbnLink, searchLink, googleLink]);
  });
});

describe("how long a browser keeps a cover answer", () => {
  test("a found cover is kept for thirty days", () => {
    const response = coverResponse(
      join(testFolder("books-web-cover-"), "a.jpg"),
    );
    expect(
      [response.status, response.headers.get("Cache-Control")],
      rerun,
    ).toEqual([200, "private, max-age=2592000, immutable"]);
  });

  test("no cover is checked again each time, so a cover found later shows at once", () => {
    const response = coverResponse(null);
    expect(
      [response.status, response.headers.get("Cache-Control")],
      rerun,
    ).toEqual([404, "private, no-cache"]);
  });
});
