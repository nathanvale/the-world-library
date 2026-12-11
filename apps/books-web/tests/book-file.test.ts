import { describe, expect, test } from "bun:test";
import { bookFileRoute, type BookCard } from "../src/book-card";
import { bookFileRequest } from "../src/book-file.server";

const md5 = "04cefa6a0000000000000000000000aa";
const book: BookCard = {
  id: `md5:${md5}`,
  md5,
  title: "Nigella Express",
  author: "Nigella Lawson",
  year: "2007",
  format: "pdf",
  sizeBytes: 243_761,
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
});
