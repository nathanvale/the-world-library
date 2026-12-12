import { describe, expect, test } from "bun:test";
import {
  type ChatMessage,
  announcementFor,
  readerMessageCount,
  newConversation,
  threadMessages,
  readerFailure,
  newMessagesFrom,
} from "../src/chat-thread";

const rerun = "rerun: bun test apps/books-web/tests/chat-thread.test.ts";

const asked: ChatMessage = { kind: "asked", id: "a", text: "breath" };
const found: ChatMessage = {
  kind: "books",
  id: "b",
  search: {
    query: "breath",
    total: 1234,
    books: ["epub", "epub", "pdf", "mobi"].map((format, index) => ({
      id: `md5:${String(index)}`,
      md5: null,
      title: index === 2 ? "Cloudstreet" : "Breath",
      author: "Tim Winton",
      year: null,
      format,
      sizeBytes: null,
      languages: ["en"],
    })),
  },
};
const none: ChatMessage = {
  kind: "books",
  id: "c",
  search: {
    query: "zzz",
    total: 0,
    books: [],
  },
};
const said: ChatMessage = {
  kind: "said",
  id: "d",
  text: "Here is *Breath*\nby Tim Winton.",
};
const saved: ChatMessage = {
  kind: "file",
  id: "e",
  link: {
    md5: "04cefa6a0000000000000000000000aa",
    fileUrl: "/x",
    sizeBytes: 1,
  },
};
const problem: ChatMessage = {
  kind: "problem",
  id: "f",
  text: "Error: Error: The library did not answer.",
};

describe("the live region says only what is new", () => {
  test("only messages the reader has not seen come back, in order", () => {
    const seen = new Set(["a", "b"]);
    expect(newMessagesFrom(seen, [asked, found, said, problem]), rerun).toEqual(
      [said, problem],
    );
  });

  test("nothing comes back when every message was seen", () => {
    expect(newMessagesFrom(new Set(["a", "d"]), [asked, said]), rerun).toEqual(
      [],
    );
  });

  test("the reader's own question is never read back", () => {
    expect(announcementFor([asked]), rerun).toBe("");
  });

  test("results, a reply, a saved file and a problem are spoken plainly", () => {
    expect(announcementFor([found, said, saved, problem]), rerun).toBe(
      "Showing 2 EPUB or PDF books in English. Here is Breath by Tim Winton. The book is ready to save. The library did not answer.",
    );
  });

  test("an empty search names what was asked for", () => {
    expect(announcementFor([none]), rerun).toBe("No books found for zzz.");
  });

  test("a long reply is cut at 300 characters", () => {
    const long: ChatMessage = { kind: "said", id: "g", text: "a".repeat(301) };
    expect(announcementFor([long]), rerun).toBe(`${"a".repeat(300)}…`);
  });

  test("a reply of exactly 300 characters is spoken whole", () => {
    const edge: ChatMessage = { kind: "said", id: "h", text: "b".repeat(300) };
    expect(announcementFor([edge]), rerun).toBe("b".repeat(300));
  });
});

describe("problems read without the programmer's prefix", () => {
  test("every leading Error: is removed", () => {
    expect(readerFailure("Error: Error: No answer."), rerun).toBe("No answer.");
  });

  test("an Error: inside the sentence stays", () => {
    expect(readerFailure("It said Error: twice."), rerun).toBe(
      "It said Error: twice.",
    );
  });
});

const sentAt = (after: number) => ({ id: "s", text: "the rider", after });

function chatWith(
  messages: readonly ChatMessage[],
  sending: ReturnType<typeof sentAt> | null,
  failure: string | null,
) {
  return {
    ...newConversation("chat-1"),
    messages,
    sending,
    failure:
      failure === null
        ? null
        : { kind: "problem" as const, id: "f1", text: failure },
  };
}

describe("a sent question shows at once and gives way to the saved one", () => {
  test("a question in a new chat shows straight away, marked as sending", () => {
    expect(threadMessages(chatWith([], sentAt(0), null)), rerun).toEqual([
      { kind: "asked", id: "s", text: "the rider", sending: true },
    ]);
  });

  test("a chat that already asked the same words still shows the new question", () => {
    const earlier: ChatMessage = { kind: "asked", id: "a", text: "the rider" };
    expect(threadMessages(chatWith([earlier], sentAt(1), null)), rerun).toEqual(
      [earlier, { kind: "asked", id: "s", text: "the rider", sending: true }],
    );
  });

  test("once the transcript has the question, it is shown once", () => {
    const saved: ChatMessage = { kind: "asked", id: "a", text: "the rider" };
    expect(threadMessages(chatWith([saved], sentAt(0), null)), rerun).toEqual([
      saved,
    ]);
  });

  test("a failed send shows its problem after the thread", () => {
    expect(
      threadMessages(chatWith([asked], null, "The library did not answer.")),
      rerun,
    ).toEqual([
      asked,
      { kind: "problem", id: "f1", text: "The library did not answer." },
    ]);
  });

  test("the questions asked are counted for the next send", () => {
    expect(readerMessageCount([asked, found, asked, said]), rerun).toBe(2);
  });
});

describe("a search the librarian tried again shows once", () => {
  const book = {
    id: "md5:aa",
    md5: null,
    title: "Breath",
    author: "Tim Winton",
    year: null,
    format: "epub",
    sizeBytes: null,
    languages: ["en"],
  };
  const miss = (id: string): ChatMessage => ({
    kind: "books",
    id,
    search: { query: id, total: 0, books: [] },
  });
  const hit = (id: string): ChatMessage => ({
    kind: "books",
    id,
    search: { query: id, total: 1, books: [book] },
  });
  const ask = (id: string): ChatMessage => ({ kind: "asked", id, text: id });
  const say: ChatMessage = { kind: "said", id: "s", text: "Nothing found." };
  const ids = (messages: readonly ChatMessage[]) =>
    threadMessages(chatWith(messages, null, null)).map((each) => each.id);

  test("only the last empty search of a question is shown", () => {
    expect(
      ids([ask("q"), miss("m1"), miss("m2"), miss("m3"), say]),
      rerun,
    ).toEqual(["q", "m3", "s"]);
  });

  test("an empty search gives way to the one that found books", () => {
    expect(ids([ask("q"), miss("m1"), hit("h1")]), rerun).toEqual(["q", "h1"]);
  });

  test("a search that found books stays when another follows", () => {
    expect(ids([ask("q"), hit("h1"), miss("m1"), hit("h2")]), rerun).toEqual([
      "q",
      "h1",
      "h2",
    ]);
  });

  test("an empty search stays when the next search answers a new question", () => {
    expect(ids([ask("q1"), miss("m1"), ask("q2"), miss("m2")]), rerun).toEqual([
      "q1",
      "m1",
      "q2",
      "m2",
    ]);
  });
});
