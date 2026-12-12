import { describe, expect, test } from "bun:test";
import {
  type ChatMessage,
  announcementFor,
  readerFailure,
  newMessagesFrom,
} from "../src/chat-thread";

const rerun = "rerun: bun test apps/books-web/tests/chat-thread.test.ts";

const asked: ChatMessage = { kind: "asked", id: "a", text: "breath" };
const found: ChatMessage = {
  kind: "books",
  id: "b",
  search: { query: "breath", total: 1234, books: [] },
};
const none: ChatMessage = {
  kind: "books",
  id: "c",
  search: { query: "zzz", total: 0, books: [] },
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
      "Found 1,234 matches. Here is Breath by Tim Winton. The book is ready to save. The library did not answer.",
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
