import { describe, expect, mock, test } from "bun:test";
import { bookPageRequest, readBookPage } from "../src/book-page.server";

const rerun = "rerun: bun test apps/books-web/tests/book-page.test.ts";
const md5 = "099db5cce2003bee0f507a99ed74e1a4";
const record = {
  record: {
    id: `md5:${md5}`,
    md5,
    title: "Mother Love",
    author: "Maureen Carter",
    year: null,
    languages: ["en"],
    extension: "epub",
    filesize_bytes: 315_289,
  },
};

describe("a shared book page", () => {
  test("shows the catalogue record for the book in its link", async () => {
    const asked: string[] = [];
    const book = await readBookPage(md5, async (wanted) => {
      asked.push(wanted);
      return record;
    });
    expect([book, asked], rerun).toEqual([
      {
        id: `md5:${md5}`,
        md5,
        title: "Mother Love",
        author: "Maureen Carter",
        year: null,
        format: "epub",
        sizeBytes: 315_289,
        languages: ["en"],
      },
      [md5],
    ]);
  });

  test("finds nothing when the catalogue answers for another book", async () => {
    const other = { record: { ...record.record, md5: "0".repeat(32) } };
    expect(await readBookPage(md5, async () => other), rerun).toBeNull();
  });

  test("finds nothing when the catalogue refuses", async () => {
    const quiet = mock(() => {});
    const logged = console.error;
    console.error = quiet;
    try {
      const book = await readBookPage(md5, async () => {
        throw new Error("get_catalog_record refused");
      });
      expect([book, quiet.mock.calls.length], rerun).toEqual([null, 1]);
    } finally {
      console.error = logged;
    }
  });

  test("takes only a 32 character lower-case md5 from a link", () => {
    expect(bookPageRequest(md5), rerun).toBe(md5);
    for (const wrong of [
      md5.slice(1),
      `${md5}0`,
      md5.toUpperCase(),
      `${md5.slice(1)}g`,
      42,
    ]) {
      expect(() => bookPageRequest(wrong), `${String(wrong)} ${rerun}`).toThrow(
        "Unknown book",
      );
    }
  });
});
