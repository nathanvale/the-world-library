import { describe, expect, test } from "bun:test";
import type { BookCard } from "../src/book-card";
import {
  type BookFilter,
  filterBooks,
  filterChips,
  filterAnnouncement,
  startFilter,
  toggledFilter,
} from "../src/book-filter";
import { threadFilter, workBooks } from "../src/book-filter-view";
import type { ChatMessage } from "../src/chat-thread";
import { threadFollow } from "../src/reader-focus";

const rerun = "rerun: bun test apps/books-web/tests/book-filter.test.ts";

function book(
  id: string,
  format: string | null,
  languages: string[],
): BookCard {
  return {
    id,
    md5: null,
    title: id,
    author: "Tim Winton",
    year: null,
    format,
    sizeBytes: null,
    languages,
  };
}

const shelf = [
  book("epub-en", "epub", ["en"]),
  book("epub-en-gb", "EPUB", ["en-GB"]),
  book("pdf-en", "pdf", ["en"]),
  book("mobi-en", "mobi", ["en"]),
  book("epub-fr", "epub", ["fr"]),
  book("pdf-de", "pdf", ["de"]),
  book("epub-unlisted", "epub", []),
];
const household: BookFilter = { formats: ["epub", "pdf"], languages: ["en"] };

function ids(books: readonly BookCard[], filter: BookFilter): string[] {
  return filterBooks(books, filter).map((each) => each.id);
}

function chip(books: readonly BookCard[], filter: BookFilter, value: string) {
  const found = filterChips(books, filter).find((each) => each.value === value);
  return found === undefined
    ? null
    : [found.label, found.count, found.on, found.disabled];
}

describe("which books a filter shows", () => {
  test("a book needs a chosen format and a chosen language", () => {
    expect(ids(shelf, household), rerun).toEqual([
      "epub-en",
      "epub-en-gb",
      "pdf-en",
      "epub-unlisted",
    ]);
  });

  test("a regional code counts as its language", () => {
    expect(
      ids(shelf, { formats: ["epub"], languages: ["en"] }),
      rerun,
    ).toContain("epub-en-gb");
  });

  test("a book with no language listed is shown whatever the language", () => {
    expect(ids(shelf, { formats: ["epub"], languages: ["fr"] }), rerun).toEqual(
      ["epub-fr", "epub-unlisted"],
    );
  });

  test("a book with no format is filed under other", () => {
    const books = [book("bare", null, ["en"]), book("epub", "epub", ["en"])];
    expect(
      ids(books, { formats: ["other"], languages: ["en"] }),
      rerun,
    ).toEqual(["bare"]);
  });
});

describe("where a fetched set starts", () => {
  test("English EPUB and PDF when the set has them", () => {
    expect(startFilter(shelf), rerun).toEqual(household);
  });

  test("only the household formats the set really has", () => {
    const books = [book("a", "pdf", ["en"]), book("b", "mobi", ["en"])];
    expect(startFilter(books), rerun).toEqual({
      formats: ["pdf"],
      languages: ["en"],
    });
  });

  test("every English format when English has no EPUB or PDF", () => {
    const books = [book("a", "mobi", ["en"]), book("b", "epub", ["fr"])];
    expect(startFilter(books), rerun).toEqual({
      formats: ["epub", "mobi"],
      languages: ["en"],
    });
  });

  test("every language when nothing is in English", () => {
    const books = [book("a", "epub", ["fr"]), book("b", "mobi", ["de"])];
    expect(startFilter(books), rerun).toEqual({
      formats: ["epub"],
      languages: ["de", "fr"],
    });
  });

  test("everything when no household choice matches", () => {
    const books = [book("a", "mobi", ["fr"]), book("b", "azw3", ["de"])];
    expect(startFilter(books), rerun).toEqual({
      formats: ["azw3", "mobi"],
      languages: ["de", "fr"],
    });
  });

  test("an empty set starts with nothing chosen", () => {
    expect(startFilter([]), rerun).toEqual({ formats: [], languages: [] });
  });
});

describe("what each chip says", () => {
  test("a chip counts books, so two editions of one book count once", () => {
    const editions = [
      { ...book("breath-1", "epub", ["en"]), title: "Breath" },
      { ...book("breath-2", "epub", ["en"]), title: "Breath" },
      { ...book("breath-3", "pdf", ["en"]), title: "Breath" },
      { ...book("dirt-music", "epub", ["en"]), title: "Dirt Music" },
    ];
    expect(
      [chip(editions, household, "epub"), chip(editions, household, "en")],
      rerun,
    ).toEqual([
      ["EPUB", 2, true, false],
      ["English", 2, true, true],
    ]);
  });

  test("household chips come first, then the rest by how many there are", () => {
    const order = filterChips(shelf, household).map((each) => each.value);
    expect(order, rerun).toEqual(["epub", "pdf", "mobi", "en", "de", "fr"]);
  });

  test("the format with more books comes before one earlier in the alphabet", () => {
    const books = [
      book("a", "mobi", ["en"]),
      book("b", "mobi", ["en"]),
      book("c", "azw3", ["en"]),
    ];
    const order = filterChips(books, startFilter(books))
      .filter((each) => each.kind === "format")
      .map((each) => each.value);
    expect(order, rerun).toEqual(["mobi", "azw3"]);
  });

  test("a format counts the books in the chosen languages", () => {
    expect(
      [chip(shelf, household, "epub"), chip(shelf, household, "mobi")],
      rerun,
    ).toEqual([
      ["EPUB", 3, true, false],
      ["MOBI", 1, false, false],
    ]);
  });

  test("a language counts the books in the chosen formats", () => {
    expect(
      [chip(shelf, household, "en"), chip(shelf, household, "de")],
      rerun,
    ).toEqual([
      ["English", 3, true, false],
      ["German", 1, false, false],
    ]);
  });

  test("a chip that would add nothing cannot be turned on", () => {
    const onlyEpub: BookFilter = { formats: ["epub"], languages: ["de"] };
    const books = [book("a", "epub", ["de"]), book("b", "pdf", ["en"])];
    expect(chip(books, onlyEpub, "pdf"), rerun).toEqual([
      "PDF",
      0,
      false,
      true,
    ]);
  });

  test("the last chip holding books cannot be turned off", () => {
    const books = [book("a", "epub", ["en"]), book("b", "pdf", ["fr"])];
    expect(
      [chip(books, household, "epub"), chip(books, household, "en")],
      rerun,
    ).toEqual([
      ["EPUB", 1, true, true],
      ["English", 1, true, true],
    ]);
  });

  test("a chip can be turned off while another still holds books", () => {
    expect(chip(shelf, household, "epub"), rerun).toEqual([
      "EPUB",
      3,
      true,
      false,
    ]);
  });

  test("no more than five languages are offered", () => {
    const books = ["en", "fr", "de", "es", "it", "pt", "nl"].map((code) =>
      book(code, "epub", [code]),
    );
    const languages = filterChips(books, startFilter(books)).filter(
      (each) => each.kind === "language",
    );
    expect(
      languages.map((each) => each.value),
      rerun,
    ).toEqual(["en", "de", "es", "fr", "it"]);
  });

  test("a code with no English name shows as the code", () => {
    const books = [book("a", "epub", ["zz-not-a-language-code-at-all"])];
    expect(chip(books, startFilter(books), "zz"), rerun).toEqual([
      "ZZ",
      1,
      true,
      true,
    ]);
  });
});

describe("pressing a chip", () => {
  test("turns it on, or off, and leaves the rest", () => {
    const wider = toggledFilter(household, "format", "mobi");
    const narrower = toggledFilter(wider, "format", "epub");
    const french = toggledFilter(household, "language", "fr");
    expect([wider, narrower, french], rerun).toEqual([
      { formats: ["epub", "pdf", "mobi"], languages: ["en"] },
      { formats: ["pdf", "mobi"], languages: ["en"] },
      { formats: ["epub", "pdf"], languages: ["en", "fr"] },
    ]);
  });
});

describe("what the page says is showing", () => {
  test("the count, the formats and the languages", () => {
    expect(
      [
        filterAnnouncement(9, { formats: ["epub"], languages: ["en"] }),
        filterAnnouncement(1, household),
        filterAnnouncement(4, {
          formats: ["epub", "pdf", "mobi"],
          languages: ["en", "fr"],
        }),
        filterAnnouncement(2, { formats: ["epub"], languages: [] }),
      ],
      rerun,
    ).toEqual([
      "9 EPUB books in English.",
      "1 EPUB or PDF book in English.",
      "4 EPUB, PDF or MOBI books in English or French.",
      "2 EPUB books.",
    ]);
  });
});

describe("the filter belongs to the latest results", () => {
  const results = (id: string, books: readonly BookCard[]): ChatMessage => ({
    kind: "books",
    id,
    search: { query: id, total: books.length, books },
  });
  const said: ChatMessage = { kind: "said", id: "s", text: "Here you go." };
  const thread = [
    results("first", [book("a", "mobi", ["fr"])]),
    said,
    results("second", shelf),
  ];
  const wider = {
    id: "second",
    turn: 1,
    filter: { formats: ["mobi"], languages: ["en"] },
  };

  test("untouched results start from the household filter and say nothing", () => {
    const { id, filter, touched, spoken } = threadFilter(thread, null);
    expect({ id, filter, touched, spoken }, rerun).toEqual({
      id: "second",
      filter: household,
      touched: false,
      spoken: null,
    });
  });

  test("a pressed chip is kept, and what is showing is spoken", () => {
    const { filter, touched, spoken } = threadFilter(thread, wider);
    expect({ filter, touched, spoken }, rerun).toEqual({
      filter: wider.filter,
      touched: true,
      spoken: { turn: 1, words: "1 MOBI book in English." },
    });
  });

  test("a choice made on older results does not carry to new ones", () => {
    const older = { ...wider, id: "first" };
    const { filter, touched } = threadFilter(thread, older);
    expect({ filter, touched }, rerun).toEqual({
      filter: household,
      touched: false,
    });
  });

  test("a thread with no results has no chips", () => {
    const { id, chips } = threadFilter(thread.slice(1, 2), null);
    expect({ id, chips }, rerun).toEqual({ id: null, chips: [] });
  });

  test("the books shown are one per work, the recommended edition", () => {
    const books = [
      { ...book("pdf", "pdf", ["en"]), title: "Breath" },
      { ...book("epub", "epub", ["en"]), title: "Breath" },
      { ...book("fr", "epub", ["fr"]), title: "Respire" },
    ];
    expect(
      workBooks(books, household).map((each) => each.id),
      rerun,
    ).toEqual(["epub"]);
  });
});

describe("the thread follows new messages only from the end", () => {
  const at = (scrollTop: number) => ({
    scrollHeight: 2000,
    clientHeight: 600,
    scrollTop,
  });

  test("at the end, or within 60 pixels of it, it follows", () => {
    expect([threadFollow(at(1400)), threadFollow(at(1340))], rerun).toEqual([
      true,
      true,
    ]);
  });

  test("61 pixels up, it stays where the reader is", () => {
    expect([threadFollow(at(1339)), threadFollow(at(0))], rerun).toEqual([
      false,
      false,
    ]);
  });
});
