import { describe, expect, test } from "bun:test";
import type { BookCard } from "../src/book-card";
import { BookView } from "../src/book-card-view";
import { startFilter } from "../src/book-filter";
import { threadFilter } from "../src/book-filter-view";
import { bookWorks } from "../src/book-work";
import { BookSearchView, BookWorkView } from "../src/book-work-view";
import {
  type Conversation,
  newConversation,
  withMessages,
} from "../src/chat-thread";
import { ChatThreadView, ThreadFollowControl } from "../src/chat-thread-view";
import { ConversationView } from "../src/conversation-view";
import { emptyCard, ideasFor, shelfWith } from "../src/reader-card";
import {
  FirstQuestionsView,
  ReaderCardDialog,
  ReaderNoteView,
} from "../src/reader-card-view";
import { pageMarkup, viewFailures } from "./support/view-failure";

const rerun = "rerun: bun test apps/books-web/tests/reader-view.test.tsx";

function pdfBook(): BookCard {
  return {
    id: "md5:aa",
    md5: "04cefa6a0000000000000000000000aa",
    title: "The Rider",
    author: "Tim Winton",
    year: "1995",
    format: "pdf",
    sizeBytes: 11_500_000,
    languages: ["en"],
  };
}

function epubBook(): BookCard {
  return { ...pdfBook(), id: "md5:bb", format: "epub", title: "Breath" };
}

function talkedConversation(): Conversation {
  return withMessages(
    { ...newConversation("chat-1"), session: "s-1", state: "saved" },
    [
      { kind: "asked", id: "m1", text: "tim winton books" },
      {
        kind: "books",
        id: "m2",
        search: {
          query: "tim winton",
          total: 2,
          books: [pdfBook(), epubBook()],
        },
      },
      { kind: "said", id: "m3", text: "I found *Breath* and *The Rider*." },
      { kind: "problem", id: "m4", text: "Error: The library did not answer." },
    ],
  );
}

function threadView(conversation: Conversation) {
  return (
    <ChatThreadView
      conversation={conversation}
      busy={false}
      draft=""
      onDraft={() => undefined}
      onSend={() => undefined}
      onAsk={() => undefined}
      onOpen={() => undefined}
      filtering={threadFilter(conversation.messages, null)}
      onFilter={() => undefined}
      greeting="Hi Melanie, what would you like to read?"
      ideas={ideasFor(emptyCard)}
      intro={null}
    />
  );
}

function conversationView(modal: boolean, loading = false) {
  return (
    <ConversationView
      conversations={[newConversation("chat-0"), talkedConversation()]}
      activeId="chat-1"
      books={[pdfBook(), epubBook()]}
      open={modal}
      modal={modal}
      inert={false}
      loading={loading}
      onNew={() => undefined}
      onChoose={() => undefined}
      onOpenBook={() => undefined}
      shelf={shelfWith(
        [],
        {
          md5: "04cefa6a0000000000000000000000aa",
          name: "books-web-breath.pdf",
        },
        1,
      )}
      onCard={() => undefined}
    />
  );
}

describe("books-web views pass every axe rule that applies to a fragment", () => {
  test("the jump to the latest message arrow, plain and with a new reply", async () => {
    const found = await viewFailures(
      <div className="dock">
        <ThreadFollowControl onJump={() => undefined} fresh={false} />
        <ThreadFollowControl onJump={() => undefined} fresh={true} />
      </div>,
    );
    expect(found, rerun).toEqual([]);
  });

  test("the empty chat with its message box and ideas", async () => {
    const found = await viewFailures(threadView(newConversation("chat-0")));
    expect(found, rerun).toEqual([]);
  });

  test("a thread with results, a reply and a problem", async () => {
    const found = await viewFailures(threadView(talkedConversation()));
    expect(found, rerun).toEqual([]);
  });

  test("a work with a cover and other editions folded away", async () => {
    const [work] = bookWorks([
      pdfBook(),
      { ...pdfBook(), id: "md5:cc", format: "epub", year: "2001" },
      { ...pdfBook(), id: "md5:dd", md5: null },
    ]);
    const found =
      work === undefined
        ? ["no work"]
        : await viewFailures(
            <ul>
              <BookWorkView
                place="m1"
                appeal="A quiet, tender read about a boy and his horse."
                work={work}
                named={true}
                onOpen={() => undefined}
              />
            </ul>,
          );
    expect(found, rerun).toEqual([]);
  });

  test("results, with books and with none", async () => {
    const search = {
      query: "tim winton",
      total: 2,
      books: [pdfBook(), epubBook()],
    };
    const view = (books: readonly BookCard[]) => (
      <BookSearchView
        place="m1"
        search={{ ...search, books }}
        filter={startFilter(books)}
        fresh={true}
        named={true}
        onOpen={() => undefined}
      />
    );
    const found = await viewFailures(view(search.books));
    const none = await viewFailures(view([]));
    expect({ found, none }, rerun).toEqual({ found: [], none: [] });
  });

  test("the chat list as a sidebar and as a modal drawer", async () => {
    const sidebar = await viewFailures(conversationView(false));
    const drawer = await viewFailures(conversationView(true));
    expect({ sidebar, drawer }, rerun).toEqual({ sidebar: [], drawer: [] });
  });

  test("the loading chat list and the loading thread", async () => {
    const list = await viewFailures(conversationView(false, true));
    const thread = await viewFailures(
      threadView({ ...newConversation("chat-2"), session: "s-2" }),
    );
    expect({ list, thread }, rerun).toEqual({ list: [], thread: [] });
  });

  test("the book pane as a region and as a modal dialog", async () => {
    const region = await viewFailures(
      <BookView book={pdfBook()} modal={false} onClose={() => undefined} />,
    );
    const dialog = await viewFailures(
      <BookView book={epubBook()} modal onClose={() => undefined} />,
    );
    expect({ region, dialog }, rerun).toEqual({ region: [], dialog: [] });
  });

  test("the first-visit questions, the note and the reader card", async () => {
    const questions = await viewFailures(
      <main>
        <FirstQuestionsView name="Melanie" onAnswer={() => undefined} />
      </main>,
    );
    const note = await viewFailures(
      <main>
        <ReaderNoteView
          note={{ text: "Hi Mel.\n\nI made this for you.", picture: true }}
          onClose={() => undefined}
        />
      </main>,
    );
    const card = await viewFailures(
      <ReaderCardDialog
        open
        card={emptyCard}
        notes="You are talking with Melanie."
        onSave={() => undefined}
        onClear={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect({ questions, note, card }, rerun).toEqual({
      questions: [],
      note: [],
      card: [],
    });
  });

  test("the scan reports a nameless button, so a clean scan means something", async () => {
    const found = await viewFailures(
      <main>
        <button type="button" />
      </main>,
    );
    expect(
      found.map((line) => line.split(":")[0]),
      rerun,
    ).toEqual(["button-name"]);
  });
});

describe("a book card opens the book's own page", () => {
  test("the title is a link to the page and the cover is a mouse-only copy of it", () => {
    const [work] = bookWorks([pdfBook()]);
    const markup =
      work === undefined
        ? ""
        : pageMarkup(
            <ul>
              <BookWorkView
                place="m1"
                appeal={null}
                work={work}
                named={false}
                onOpen={() => undefined}
              />
            </ul>,
          );
    const page = "/works/04cefa6a0000000000000000000000aa";
    expect(
      {
        title: markup.includes(`class="title-link" href="${page}"`),
        cover: /<a[^>]*class="cover-link"[^>]*>/.exec(markup)?.[0] ?? "",
      },
      rerun,
    ).toEqual({
      title: true,
      cover: `<a class="cover-link" tabindex="-1" aria-hidden="true" href="${page}">`,
    });
  });
});
