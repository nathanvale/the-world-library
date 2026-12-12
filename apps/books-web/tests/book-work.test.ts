import { describe, expect, test } from "bun:test";
import type { BookCard } from "../src/book-card";
import {
  bookWorks,
  coverRoute,
  coverTint,
  coverTintCount,
  readerName,
} from "../src/book-work";

const rerun = "rerun: bun test apps/books-web/tests/book-work.test.ts";

function card(id: string, over: Partial<BookCard>): BookCard {
  return {
    id,
    md5: id.padEnd(32, "0"),
    title: "Breath",
    author: "Tim Winton",
    year: "2008",
    format: "epub",
    sizeBytes: 1000,
    languages: ["en"],
    ...over,
  };
}

function shape(books: readonly BookCard[]) {
  return bookWorks(books).map((work) => ({
    title: work.title,
    author: work.author,
    editions: work.editions.map((edition) => edition.id),
  }));
}

describe("a name reads the way a person would say it", () => {
  test("surname first becomes first name first", () => {
    expect(readerName("Winton, Tim"), rerun).toBe("Tim Winton");
  });

  test("a bracketed repeat is dropped", () => {
    expect(readerName("Tim Winton [Winton, Tim]"), rerun).toBe("Tim Winton");
  });

  test("shouting becomes title case", () => {
    expect(readerName("WINTON, TIM"), rerun).toBe("Tim Winton");
  });

  test("several authors each read first name first", () => {
    expect(readerName("Gaiman, Neil; Pratchett, Terry"), rerun).toBe(
      "Neil Gaiman, Terry Pratchett",
    );
  });

  test("a catalogue credit role after a name is dropped", () => {
    expect(
      [
        readerName("Strang, Melanie, author"),
        readerName("Gaiman, Neil, editor; Pratchett, Terry, Translator"),
        readerName("Winton, Tim, ed."),
      ],
      rerun,
    ).toEqual(["Melanie Strang", "Neil Gaiman, Terry Pratchett", "Tim Winton"]);
  });

  test("life dates are dropped", () => {
    expect(readerName("Winton, Tim, 1960-"), rerun).toBe("Tim Winton");
  });

  test("one author written three ways is named once", () => {
    expect(readerName("TIM WINTON, by Tim Winton, Winton, Tim"), rerun).toBe(
      "Tim Winton",
    );
  });

  test("a surname with initials reads initials first", () => {
    expect(readerName("Tolkien, J. R. R."), rerun).toBe("J. R. R. Tolkien");
  });

  test("two full names separated by a comma stay two authors", () => {
    expect(readerName("Neil Gaiman, Terry Pratchett"), rerun).toBe(
      "Neil Gaiman, Terry Pratchett",
    );
  });

  test("a name already in order is left alone", () => {
    expect(readerName("Ursula K. Le Guin"), rerun).toBe("Ursula K. Le Guin");
  });
});

describe("editions of one book become one work", () => {
  test("the same title under differently written names is one work", () => {
    const books = [
      card("a", { author: "Winton, Tim" }),
      card("b", { author: "Tim Winton [Winton, Tim]" }),
      card("c", { author: "WINTON TIM", title: "BREATH (A-FORMAT)" }),
    ];
    expect(shape(books), rerun).toEqual([
      { title: "Breath", author: "Tim Winton", editions: ["a", "b", "c"] },
    ]);
  });

  test("a leading The does not split a work", () => {
    const books = [
      card("a", { title: "The Riders" }),
      card("b", { title: "The Riders" }),
      card("c", { title: "Riders" }),
    ];
    expect(shape(books), rerun).toEqual([
      { title: "The Riders", author: "Tim Winton", editions: ["a", "b", "c"] },
    ]);
  });

  test("records as the catalogue really writes them are one work", () => {
    const books = [
      card("a", { author: "Winton Tim" }),
      card("b", { title: "Breath: A Novel", author: "Winton, Tim, 1960-" }),
      card("c", { title: "Breath. Tim Winton" }),
      card("d", { title: "Breath Winton Tim", author: "Tim Winton; A Reader" }),
    ];
    expect(shape(books), rerun).toEqual([
      { title: "Breath", author: "Tim Winton", editions: ["a", "b", "c", "d"] },
    ]);
  });

  test("a work's book is its recommended edition under the clean names", () => {
    const [work] = bookWorks([
      card("pdf", { format: "pdf", author: "Winton, Tim" }),
      card("epub", { title: "BREATH", author: "Winton, Tim" }),
      card("other", { author: "Winton, Tim" }),
    ]);
    expect(
      [work?.book?.id, work?.book?.title, work?.book?.author],
      rerun,
    ).toEqual(["epub", "Breath", "Tim Winton"]);
  });

  test("an initial in a name does not split a work", () => {
    const books = [
      card("a", { author: "Annie Proulx" }),
      card("b", { author: "Annie Proulx" }),
      card("c", { author: "E. Annie Proulx" }),
      card("d", { author: "Proulx, E. Annie" }),
    ];
    expect(shape(books), rerun).toEqual([
      {
        title: "Breath",
        author: "Annie Proulx",
        editions: ["a", "b", "c", "d"],
      },
    ]);
  });

  test("a name that is only initials still counts as a name", () => {
    const books = [
      card("a", { author: "A. B." }),
      card("b", { author: "C. D." }),
    ];
    expect(
      shape(books).map((work) => work.author),
      rerun,
    ).toEqual(["A. B.", "C. D."]);
  });

  test("a title keeps its subtitle and loses stray spacing", () => {
    const [work] = bookWorks([
      card("a", { title: "Minimum of two : stories" }),
    ]);
    expect(work?.title, rerun).toBe("Minimum of two: stories");
  });

  test("a book about an author is not that author's book", () => {
    const books = [
      card("a", { title: "Cloudstreet" }),
      card("b", { title: "Tim Winton Cloudstreet", author: "Kurt Rademacher" }),
    ];
    expect(
      shape(books).map((work) => work.title),
      rerun,
    ).toEqual(["Cloudstreet", "Tim Winton Cloudstreet"]);
  });

  test("a different title by the same author stays a separate work", () => {
    const books = [
      card("a", {}),
      card("b", { title: "Cloudstreet" }),
      card("c", { title: "Cloudstreet: The Screenplay" }),
    ];
    expect(
      shape(books).map((work) => work.title),
      rerun,
    ).toEqual(["Breath", "Cloudstreet", "Cloudstreet: The Screenplay"]);
  });

  test("the same title by another author stays a separate work", () => {
    const books = [card("a", {}), card("b", { author: "James Nestor" })];
    expect(
      shape(books).map((work) => work.author),
      rerun,
    ).toEqual(["Tim Winton", "James Nestor"]);
  });

  test("a record with title and author swapped joins the right work", () => {
    const books = [
      card("a", {}),
      card("b", {}),
      card("c", { title: "Tim Winton", author: "Breath" }),
    ];
    expect(shape(books), rerun).toEqual([
      { title: "Breath", author: "Tim Winton", editions: ["a", "b", "c"] },
    ]);
  });

  test("the work with the most editions comes first, ties in catalogue order", () => {
    const books = [
      card("a", { title: "A Study Guide to Breath", author: "Helen Parr" }),
      card("b", { title: "Dirt Music" }),
      card("c", {}),
      card("d", {}),
    ];
    expect(
      shape(books).map((work) => work.title),
      rerun,
    ).toEqual(["Breath", "A Study Guide to Breath", "Dirt Music"]);
  });

  test("two swapped records join the larger group written the right way", () => {
    const swapped = { title: "Tim Winton", author: "Breath" };
    const books = [
      card("a", {}),
      card("b", {}),
      card("c", {}),
      card("d", swapped),
      card("e", swapped),
    ];
    expect(shape(books), rerun).toEqual([
      {
        title: "Breath",
        author: "Tim Winton",
        editions: ["a", "b", "c", "d", "e"],
      },
    ]);
  });

  test("a lone record with title and author swapped is turned by the set's authors", () => {
    const books = [
      card("a", { title: "Cloudstreet" }),
      card("b", { title: "Dirt Music" }),
      card("c", { title: "Tim Winton", author: "Breath" }),
    ];
    expect(shape(books).at(-1), rerun).toEqual({
      title: "Breath",
      author: "Tim Winton",
      editions: ["c"],
    });
  });

  test("a book about one author by another known author is left alone", () => {
    const books = [
      card("a", { title: "Cloudstreet" }),
      card("b", { title: "Dirt Music" }),
      card("c", { title: "Study Notes", author: "Helen Parr" }),
      card("d", { title: "Tim Winton", author: "Helen Parr" }),
    ];
    expect(shape(books).at(-1), rerun).toEqual({
      title: "Tim Winton",
      author: "Helen Parr",
      editions: ["d"],
    });
  });

  test("one other book by that name is not enough to turn a record", () => {
    const books = [
      card("a", { title: "Cloudstreet" }),
      card("b", { title: "Tim Winton", author: "A Life" }),
    ];
    expect(shape(books).at(-1)?.title, rerun).toBe("Tim Winton");
  });

  test("a book titled with a name nobody else wrote under is left alone", () => {
    const books = [
      card("a", { title: "Cloudstreet" }),
      card("b", { title: "Jane Eyre", author: "Charlotte Bronte" }),
    ];
    expect(shape(books).at(-1)?.title, rerun).toBe("Jane Eyre");
  });
});

describe("the recommended edition comes first", () => {
  test("EPUB comes before PDF, and PDF before anything else", () => {
    const books = [
      card("mobi", { format: "mobi" }),
      card("pdf", { format: "pdf" }),
      card("epub", { format: "epub" }),
    ];
    expect(shape(books)[0]?.editions, rerun).toEqual(["epub", "pdf", "mobi"]);
  });

  test("a copy that cannot be downloaded goes last", () => {
    const books = [card("gone", { md5: null }), card("pdf", { format: "pdf" })];
    expect(shape(books)[0]?.editions, rerun).toEqual(["pdf", "gone"]);
  });

  test("within a format the newest comes first, unknown years last", () => {
    const books = [
      card("old", { year: "2008" }),
      card("unknown", { year: null }),
      card("new", { year: "2013" }),
    ];
    expect(shape(books)[0]?.editions, rerun).toEqual(["new", "old", "unknown"]);
  });

  test("the same format and year puts the larger file first", () => {
    const books = [
      card("small", { sizeBytes: 100 }),
      card("large", { sizeBytes: 900 }),
    ];
    expect(shape(books)[0]?.editions, rerun).toEqual(["large", "small"]);
  });
});

describe("every work has a cover", () => {
  test("a work asks for one cover by its clean title and author, offering up to four editions", () => {
    const md5s = ["a", "b", "c", "d", "e"].map((id) => id.repeat(32));
    const [work] = bookWorks(
      md5s.map((md5, index) =>
        card(md5, { md5, author: "Winton, Tim", year: String(2020 - index) }),
      ),
    );
    const [lone] = bookWorks([card("solo", { md5: "f".repeat(32) })]);
    expect(
      [work, lone].map((each) =>
        each === undefined ? "none" : coverRoute(each),
      ),
      rerun,
    ).toEqual([
      `/covers/${md5s[0] ?? ""}?title=Breath&author=Tim+Winton&also=${md5s.slice(1, 4).join("%2C")}&look=2`,
      `/covers/${"f".repeat(32)}?title=Breath&author=Tim+Winton&look=2`,
    ]);
  });

  test("a work with no downloadable edition asks for no cover", () => {
    const [work] = bookWorks([card("a", { md5: null })]);
    expect(work === undefined ? "none" : coverRoute(work), rerun).toBeNull();
  });

  test("the drawn cover keeps one tint per work, from the tints there are", () => {
    const [first] = bookWorks([card("a", {})]);
    const [again] = bookWorks([card("z", { author: "Winton, Tim" })]);
    const [other] = bookWorks([card("b", { title: "Cloudstreet" })]);
    const tints = [first, again, other].map((work) =>
      work === undefined ? -1 : coverTint(work),
    );
    expect(
      {
        same: tints[0] === tints[1],
        differs: tints[0] !== tints[2],
        known: tints.every((tint) => tint >= 0 && tint < coverTintCount),
      },
      rerun,
    ).toEqual({ same: true, differs: true, known: true });
  });
});
