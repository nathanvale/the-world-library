import { describe, expect, test } from "bun:test";
import {
  type BookCard,
  bookFileRoute,
  fileLinkRoute,
  isDownloadBook,
  isReadableBook,
} from "../src/book-card";
import {
  bookFileRequest,
  engineFileLink,
  readerMessage,
} from "../src/book-file.server";

const md5 = "04cefa6a0000000000000000000000aa";
const book: BookCard = {
  id: `md5:${md5}`,
  md5,
  title: "Nigella Express",
  author: "Nigella Lawson",
  year: "2007",
  format: "pdf",
  sizeBytes: 243_761,
  languages: ["en"],
};

function requestFor(address: string) {
  const url = new URL(address, "http://books.test");
  return bookFileRequest(
    url.pathname.split("/").at(-1) ?? "",
    url.searchParams,
  );
}

describe("book file", () => {
  test("a card's read route asks books-web for the file inline, by md5 and name", () => {
    expect(requestFor(bookFileRoute(book, "read"))).toEqual({
      md5,
      name: "books-web-nigella-express-04cefa6a.pdf",
      format: "pdf",
      inline: true,
      signed: null,
    });
  });

  test("a card's save route asks for an attachment", () => {
    expect(requestFor(bookFileRoute(book, "save"))?.inline).toBe(false);
  });

  test("refuses a bad md5 or a file name with a path in it", () => {
    expect(requestFor(`/books/not-an-md5?name=books-web-a.pdf`)).toBeNull();
    expect(requestFor(`/books/${md5}?name=..%2F..%2Fetc%2Fpasswd`)).toBeNull();
    expect(requestFor(`/books/${md5}?name=books-web-a/b.pdf`)).toBeNull();
  });

  test("a librarian's file link reuses its signed engine link instead of a new download", () => {
    const fileUrl =
      "https://books-mcp.nathanvale.com/files/Rhythms%20Of%20The%20Brain.epub?exp=1&sig=abc";
    const wanted = requestFor(fileLinkRoute({ md5, fileUrl, sizeBytes: 9 }));
    expect(wanted).toEqual({
      md5,
      name: "books-web-rhythms-of-the-brain.epub",
      format: "epub",
      inline: false,
      signed: fileUrl,
    });
    expect(engineFileLink(fileUrl)).toBe(fileUrl);
  });

  test("refuses a signed link that is not an engine file", () => {
    expect(() =>
      engineFileLink("https://example.com/files/book.epub?sig=abc"),
    ).toThrow("not from the library engine");
    expect(() =>
      engineFileLink("https://books-mcp.nathanvale.com/mcp?sig=abc"),
    ).toThrow("not from the library engine");
  });

  test("a PDF reads in the right column; an EPUB is handed to the device for Apple Books", () => {
    const epub: BookCard = { ...book, format: "epub" };
    expect([isReadableBook(book), isDownloadBook(book)]).toEqual([true, false]);
    expect([isReadableBook(epub), isDownloadBook(epub)]).toEqual([false, true]);
    expect(requestFor(bookFileRoute(epub, "save"))).toMatchObject({
      format: "epub",
      inline: false,
    });
  });

  test("a failed book shows the reader a plain next step, never the tool name, the error body or the MD5", () => {
    const shown = readerMessage(
      new Error(
        `download_library_file refused: {"error":"Destination path already exists: /x/books-web-a-${md5.slice(0, 8)}.pdf"}`,
      ),
    );
    expect(shown).toBe(
      "This book could not be fetched just now. Go back and try again in a minute. If it fails again, ask the librarian for a different copy.",
    );
    expect(shown).not.toContain("download_library_file");
    expect(shown).not.toContain(md5.slice(0, 8));
  });

  test("an expired download link keeps its own plain next step", () => {
    const expired =
      "This download link has expired. Ask the librarian for the book again.";
    expect(readerMessage(new Error(expired))).toBe(expired);
  });
});
