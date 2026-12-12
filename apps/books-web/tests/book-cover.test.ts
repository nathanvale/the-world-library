import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type CoverSettings,
  bookCover,
  coverLinks,
  coverRequest,
} from "../src/book-cover.server";
import { testFolder } from "./support/test-folder";

const rerun = "rerun: bun test apps/books-web/tests/book-cover.test.ts";
const first = "a".repeat(32);
const second = "b".repeat(32);
const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const linkFor = (isbn: string) =>
  `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;

type Reply = {
  readonly status: number;
  readonly bytes?: Uint8Array<ArrayBuffer>;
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
        new Response(reply.bytes ?? null, { status: reply.status }),
      );
    },
  };
  return { settings, asked };
}

async function bytesAt(path: string | null): Promise<number[] | null> {
  return path === null ? null : [...(await Bun.file(path).bytes())];
}

describe("which covers a request may ask for", () => {
  test("one edition, or up to four", () => {
    const also = [second, "c".repeat(32), "d".repeat(32)].join(",");
    expect(
      [
        coverRequest(first, new URLSearchParams()),
        coverRequest(first, new URLSearchParams({ also })),
      ],
      rerun,
    ).toEqual([[first], [first, ...also.split(",")]]);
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
});

describe("where a record's cover might be", () => {
  test("its ISBNs, thirteen digits first, and only well-formed ones", () => {
    const record = {
      identifiers: {
        isbn10: ["031242839X", "../../etc"],
        isbn13: ["9780312428396", "978-0-312", 9780312428396],
      },
    };
    expect(coverLinks(record), rerun).toEqual([
      linkFor("9780312428396"),
      linkFor("031242839X"),
    ]);
  });

  test("a record with no identifiers has nowhere to look", () => {
    expect([coverLinks({}), coverLinks(null)], rerun).toEqual([[], []]);
  });
});

describe("fetching a work's cover", () => {
  const isbn = "9780312428396";
  const withIsbn = { identifiers: { isbn13: [isbn] } };

  test("the picture is saved and served from the Mini after that", async () => {
    const { settings, asked } = await library(
      { [first]: withIsbn },
      { [linkFor(isbn)]: { status: 200, bytes: picture } },
    );
    const fetched = await bytesAt(await bookCover([first], settings));
    const again = await bytesAt(await bookCover([first], settings));
    expect({ fetched, again, asked }, rerun).toEqual({
      fetched: [...picture],
      again: [...picture],
      asked: [linkFor(isbn)],
    });
  });

  test("a later edition's ISBN is tried when the first has none", async () => {
    const { settings } = await library(
      { [first]: { identifiers: {} }, [second]: withIsbn },
      { [linkFor(isbn)]: { status: 200, bytes: picture } },
    );
    expect(
      await bytesAt(await bookCover([first, second], settings)),
      rerun,
    ).toEqual([...picture]);
  });

  test("no cover anywhere is remembered, so it is not asked for again", async () => {
    const { settings, asked } = await library({ [first]: withIsbn }, {});
    const found = [
      await bookCover([first], settings),
      await bookCover([first], settings),
    ];
    expect({ found, asked }, rerun).toEqual({
      found: [null, null],
      asked: [linkFor(isbn)],
    });
  });

  test("a cover host that is struggling is asked again next time", async () => {
    const { settings, asked } = await library(
      { [first]: withIsbn },
      { [linkFor(isbn)]: { status: 503 } },
    );
    const found = [
      await bookCover([first], settings),
      await bookCover([first], settings),
    ];
    expect({ found, asks: asked.length }, rerun).toEqual({
      found: [null, null],
      asks: 2,
    });
  });

  test("a reply that is not a JPEG picture is not saved", async () => {
    const page = new TextEncoder().encode("<html>not a picture</html>");
    const { settings } = await library(
      { [first]: withIsbn },
      { [linkFor(isbn)]: { status: 200, bytes: page } },
    );
    const found = await bookCover([first], settings);
    const saved = await readdir(settings.folder);
    expect({ found, saved }, rerun).toEqual({
      found: null,
      saved: [`${first}.none`],
    });
  });
});
