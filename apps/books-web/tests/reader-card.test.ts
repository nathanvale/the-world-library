import { describe, expect, test } from "bun:test";
import { readerRoute } from "../src/reader-route";
import {
  emptyCard,
  entriesFromText,
  ideasFor,
  librarianNotes,
  readerCardFrom,
  shelfFrom,
  shelfWith,
  titleFromFileName,
} from "../src/reader-card";

const rerun = "rerun: bun test apps/books-web/tests/reader-card.test.ts";
const sentinel = "SENTINEL-not-about-books";
const md5 = "04cefa6a0000000000000000000000aa";

describe("the reader card keeps book facts only", () => {
  test("fields that are not about reading never reach the card or the librarian", () => {
    const card = readerCardFrom({
      lovedBooks: ["Cloudstreet"],
      health: sentinel,
      family: [sentinel],
      notes: sentinel,
      career: { past: sentinel },
    });
    const notes = librarianNotes("Melanie", card, []);
    expect(
      {
        keys: Object.keys(card).sort(),
        leaked: `${JSON.stringify(card)}\n${notes}`.includes(sentinel),
      },
      rerun,
    ).toEqual({
      keys: ["appeal", "avoid", "format", "lovedAuthors", "lovedBooks"],
      leaked: false,
    });
  });

  test("the same text in a book field does reach the librarian, so the check above can fail", () => {
    const card = readerCardFrom({ lovedBooks: [sentinel] });
    expect(librarianNotes("Melanie", card, []).includes(sentinel), rerun).toBe(
      true,
    );
  });

  test("entries are trimmed, folded to one line, cut to 80 characters, deduplicated and capped at 8", () => {
    const card = readerCardFrom({
      lovedAuthors: [
        "  Tim\nWinton ",
        "Tim Winton",
        "x".repeat(90),
        ...Array.from({ length: 10 }, (_, index) => `Author ${String(index)}`),
      ],
      appeal: [3, "", "warm"],
      format: "mobi",
    });
    expect(
      {
        authors: card.lovedAuthors,
        appeal: card.appeal,
        format: card.format,
      },
      rerun,
    ).toEqual({
      authors: [
        "Tim Winton",
        "x".repeat(80),
        "Author 0",
        "Author 1",
        "Author 2",
        "Author 3",
        "Author 4",
        "Author 5",
      ],
      appeal: ["warm"],
      format: "either",
    });
  });

  test("anything but an object reads as the empty card", () => {
    expect([null, "card", 3, []].map(readerCardFrom), rerun).toEqual([
      emptyCard,
      emptyCard,
      emptyCard,
      emptyCard,
    ]);
  });

  test("text from a form splits on lines and commas", () => {
    expect(entriesFromText("Breath, Cloudstreet\n\nDirt Music"), rerun).toEqual(
      ["Breath", "Cloudstreet", "Dirt Music"],
    );
  });
});

describe("the librarian notes", () => {
  test("say each filled field once and the recently borrowed titles", () => {
    const card = readerCardFrom({
      lovedBooks: ["Cloudstreet"],
      lovedAuthors: ["Nigella Lawson"],
      appeal: ["warm", "dry and wry"],
      avoid: ["horror"],
      format: "epub",
    });
    const shelf = shelfWith([], { md5, name: "books-web-the-hobbit.epub" }, 5);
    expect(
      librarianNotes("Melanie", card, shelf).split("\n").slice(2),
      rerun,
    ).toEqual([
      "- Books loved: Cloudstreet",
      "- Authors loved: Nigella Lawson",
      "- Wants books that feel: warm; dry and wry",
      "- Would rather avoid: horror",
      "- Prefers EPUB, which opens in Apple Books",
      "- Recently borrowed: The hobbit",
    ]);
  });

  test("ask about recent reading when the card is empty", () => {
    expect(librarianNotes("Melanie", emptyCard, []), rerun).toContain(
      "ask what they loved reading lately",
    );
  });
});

describe("ideas on the welcome screen", () => {
  test("come from the card first, then the starting ideas, three in all", () => {
    const card = readerCardFrom({
      lovedBooks: ["Cloudstreet", "Breath"],
      appeal: ["cosy"],
    });
    expect({ mine: ideasFor(card), none: ideasFor(emptyCard) }, rerun).toEqual({
      mine: ["Books like Cloudstreet", "A cosy novel", "Pride and Prejudice"],
      none: [
        "Pride and Prejudice",
        "Books by Ursula K. Le Guin",
        "A cosy mystery set in Cornwall",
      ],
    });
  });
});

describe("borrowed books", () => {
  test("a book saved again moves to the top once; bad entries are dropped", () => {
    const first = shelfWith([], { md5, name: "books-web-breath.pdf" }, 1);
    const other = shelfWith(
      first,
      { md5: md5.replace("aa", "bb"), name: "books-web-dirt-music.epub" },
      2,
    );
    const again = shelfWith(other, { md5, name: "books-web-breath.pdf" }, 3);
    const read = shelfFrom([...again, { md5: "nope", name: "x", savedAt: 9 }]);
    expect(
      read.map((book) => [book.title, book.format, book.savedAt]),
      rerun,
    ).toEqual([
      ["Breath", "pdf", 3],
      ["Dirt music", "epub", 2],
    ]);
  });

  test("a file name the website did not make gives no title", () => {
    expect(
      ["books-web-.epub", "other-breath.pdf", "books-web-breath"].map(
        titleFromFileName,
      ),
      rerun,
    ).toEqual([null, null, null]);
  });
});

describe("the front door", () => {
  const household = { publicOrigin: "https://books.example.com" };

  test("a signed-in reader goes in", () => {
    expect(
      readerRoute(new Request("http://192.168.1.100:3018/"), true, household),
      rerun,
    ).toBeNull();
  });

  test("a page opened without signing in goes to the public address, path kept", () => {
    const answer = readerRoute(
      new Request("http://192.168.1.100:3018/books/x?name=a"),
      false,
      household,
    );
    expect([answer?.status, answer?.headers.get("location")], rerun).toEqual([
      302,
      "https://books.example.com/books/x?name=a",
    ]);
  });

  test("a server call without signing in is refused, not redirected", () => {
    const post = readerRoute(
      new Request("http://192.168.1.100:3018/_serverFn/abc", {
        method: "POST",
      }),
      false,
      household,
    );
    const get = readerRoute(
      new Request("http://192.168.1.100:3018/_serverFn/abc"),
      false,
      household,
    );
    const form = readerRoute(
      new Request("http://192.168.1.100:3018/", { method: "POST" }),
      false,
      household,
    );
    expect([post?.status, get?.status, form?.status], rerun).toEqual([
      401, 401, 401,
    ]);
  });
});
