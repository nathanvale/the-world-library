import { describe, expect, test } from "bun:test";
import { pageMarkup } from "./support/view-failure";
import type { BookCard } from "../src/book-card";
import { startFilter } from "../src/book-filter";
import { bookWorks } from "../src/book-work";
import {
  WorkLinkText,
  threadAppeal,
  threadWorkLinks,
  workName,
} from "../src/book-work-link";
import { BookSearchView, CoverView } from "../src/book-work-view";
import type { ChatMessage } from "../src/chat-thread";

const rerun = "rerun: bun test apps/books-web/tests/book-work-link.test.tsx";

function book(id: string, title: string, author: string): BookCard {
  return {
    id: `md5:${id}`,
    md5: `04cefa6a00000000000000000000${id.padStart(4, "0")}`,
    title,
    author,
    year: "2018",
    format: "epub",
    sizeBytes: 1_200_000,
    languages: ["en"],
  };
}

const webb = book("01", "How Not to Be a Boy", "Robert Webb");
const galloway = book(
  "02",
  "The Algebra of Happiness: Notes on the Pursuit of Success, Love, and Meaning",
  "Scott Galloway",
);

const messages: readonly ChatMessage[] = [
  { kind: "asked", id: "m1", text: "books like Notes on Being a Man" },
  {
    kind: "books",
    id: "m2",
    search: { query: "webb", total: 1, books: [webb] },
  },
  {
    kind: "books",
    id: "m3",
    search: { query: "galloway", total: 1, books: [galloway] },
  },
  {
    kind: "said",
    id: "m4",
    text: "**How Not to Be a Boy** by Robert Webb, and **The Algebra of Happiness**.",
  },
];

function hrefs(markup: string): string[] {
  return [...markup.matchAll(/href="#([^"]+)"/g)].map(
    (found) => found[1] ?? "",
  );
}

describe("a book title in the librarian's reply links to its card", () => {
  test("each title the reply names points at the card of the search that found it", () => {
    const links = threadWorkLinks(messages).get("m4") ?? new Map();
    const [webbWork] = bookWorks([webb]);
    const [gallowayWork] = bookWorks([galloway]);
    expect(webbWork === undefined || gallowayWork === undefined, rerun).toBe(
      false,
    );
    if (webbWork === undefined || gallowayWork === undefined) return;
    const markup = pageMarkup(
      <p>
        <WorkLinkText
          text="Try How Not to Be a Boy, then The Algebra of Happiness."
          links={links}
        />
      </p>,
    );
    expect(hrefs(markup), rerun).toEqual([
      workName("m2", webbWork),
      workName("m3", gallowayWork),
    ]);
  });

  test("a title inside a longer word is left as plain text", () => {
    const links = new Map([["breath", "book-m2-breath"]]);
    const markup = pageMarkup(
      <p>
        <WorkLinkText
          text="Breathless and Rebreath are not Breath."
          links={links}
        />
      </p>,
    );
    expect(markup, rerun).toBe(
      '<p>Breathless and Rebreath are not <a class="work-link" href="#book-m2-breath">Breath</a>.</p>',
    );
  });

  test("when two works in one search share a title, the one whose author the reply names is linked", () => {
    const keane = book("03", "Of Boys and Men", "Stephen T Keane");
    const reeves = book("04", "Of Boys and Men", "Richard Reeves");
    const [reevesWork] = bookWorks([reeves]);
    if (reevesWork === undefined) throw new Error(`no work ${rerun}`);
    const links = threadWorkLinks([
      {
        kind: "books",
        id: "m2",
        search: { query: "reeves", total: 2, books: [keane, reeves] },
      },
      { kind: "said", id: "m3", text: "**Of Boys and Men** by Richard Reeves" },
    ]);
    expect(links.get("m3")?.get("of boys and men"), rerun).toBe(
      workName("m2", reevesWork),
    );
  });

  test("a reply with no searches before it has no links", () => {
    const links = threadWorkLinks([
      { kind: "said", id: "m1", text: "How Not to Be a Boy" },
    ]);
    expect(links.get("m1")?.size, rerun).toBe(0);
  });
});

describe("the librarian's reason for a pick reaches its card", () => {
  test("each bulleted line that names one title becomes that card's appeal line", () => {
    const [webbWork] = bookWorks([webb]);
    const [gallowayWork] = bookWorks([galloway]);
    if (webbWork === undefined || gallowayWork === undefined) {
      throw new Error(`no work ${rerun}`);
    }
    const said: ChatMessage = {
      kind: "said",
      id: "m4",
      text: "Two for you:\n\n- **How Not to Be a Boy** by Robert Webb has the driest wit of the three.\n- **The Algebra of Happiness** and **How Not to Be a Boy** both suit a long flight.",
    };
    const appeal = threadAppeal([...messages.slice(0, 3), said]);
    expect([...appeal], rerun).toEqual([
      [
        workName("m2", webbWork),
        "How Not to Be a Boy by Robert Webb has the driest wit of the three.",
      ],
    ]);
  });
});

describe("a long result list shows six books first", () => {
  const books = Array.from({ length: 8 }, (_, index) =>
    book(
      String(index + 10),
      `Book number ${String(index + 1)}`,
      `Writer ${String(index)}`,
    ),
  );
  const markup = pageMarkup(
    <BookSearchView
      place="m2"
      search={{ query: "many", total: books.length, books }}
      filter={startFilter(books)}
      fresh={false}
      named={false}
      onOpen={() => undefined}
    />,
  );

  test("the rest start hidden and every card has its link target", () => {
    const hidden = markup.slice(markup.indexOf('hidden=""'));
    expect(markup.includes('hidden=""'), rerun).toBe(true);
    expect((hidden.match(/class="book"/g) ?? []).length, rerun).toBe(2);
    for (const work of bookWorks(books)) {
      expect(markup.includes(`id="${workName("m2", work)}"`), rerun).toBe(true);
    }
    expect(markup.includes("Show 2 more books"), rerun).toBe(true);
  });
});

describe("cover pictures", () => {
  test(`only the first-viewport cover asks for a high fetch priority (${rerun})`, () => {
    const [work] = bookWorks([webb]);
    if (work === undefined) throw new Error("No work for the test book");
    const lazy = pageMarkup(<CoverView work={work} />);
    const eager = pageMarkup(<CoverView work={work} eager />);
    expect([
      /fetchpriority="([a-z]+)"/i.exec(lazy)?.[1] ?? null,
      /fetchpriority="([a-z]+)"/i.exec(eager)?.[1] ?? null,
    ]).toEqual([null, "high"]);
  });
});
