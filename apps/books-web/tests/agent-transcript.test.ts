import { describe, expect, test } from "bun:test";
import {
  readerMessage,
  transcriptMessages,
  transcriptStep,
} from "../src/agent-transcript";

const record = {
  id: "md5:04cefa6a0000000000000000000000aa",
  md5: "04cefa6a0000000000000000000000aa",
  title: "Nigella Express",
  author: "Nigella Lawson",
  year: "2007",
  extension: "pdf",
  filesize_bytes: 243_761,
};

function line(value: unknown): string {
  return JSON.stringify(value);
}

const transcript = [
  line({ type: "summary", summary: "ignored" }),
  line({
    type: "user",
    uuid: "u1",
    message: { role: "user", content: "Reader: Nigella Express please" },
  }),
  line({
    type: "assistant",
    uuid: "a1",
    message: {
      content: [
        { type: "text", text: "Searching now." },
        {
          type: "tool_use",
          id: "t1",
          name: "mcp__books__search_catalog",
          input: { query: "Nigella Express" },
        },
      ],
    },
  }),
  line({
    type: "user",
    uuid: "u2",
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: "t1",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                query: "Nigella Express",
                total: 1,
                results: [record],
              }),
            },
          ],
        },
      ],
    },
  }),
  line({
    type: "assistant",
    uuid: "a2",
    isSidechain: true,
    message: { content: [{ type: "text", text: "hidden helper" }] },
  }),
  "not json",
  line({
    type: "assistant",
    uuid: "a3",
    message: { content: [{ type: "text", text: "I found one copy." }] },
  }),
].join("\n");

describe("agent transcript", () => {
  test("reader lines, librarian text and search results become chat messages in order", () => {
    const messages = transcriptMessages(transcript);

    expect(messages.map((message) => message.kind)).toEqual([
      "asked",
      "said",
      "books",
      "said",
    ]);
    expect(messages[0]).toMatchObject({ text: "Nigella Express please" });
    expect(messages[2]).toMatchObject({
      search: {
        total: 1,
        books: [{ title: "Nigella Express", format: "pdf" }],
      },
    });
    expect(messages[3]).toMatchObject({ text: "I found one copy." });
  });

  test("a download result becomes a signed file link", () => {
    const messages = transcriptMessages(
      [
        line({
          type: "assistant",
          uuid: "a1",
          message: {
            content: [
              {
                type: "tool_use",
                id: "t2",
                name: "mcp__books__download_library_file",
                input: {},
              },
            ],
          },
        }),
        line({
          type: "user",
          uuid: "u1",
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "t2",
                content: JSON.stringify({
                  md5: record.md5,
                  bytes: 243_761,
                  file_url: "https://engine.test/files/a.pdf?sig=x",
                }),
              },
            ],
          },
        }),
      ].join("\n"),
    );

    expect(messages).toEqual([
      {
        kind: "file",
        id: "u1-tool",
        link: {
          md5: record.md5,
          sizeBytes: 243_761,
          fileUrl: "https://engine.test/files/a.pdf?sig=x",
        },
      },
    ]);
  });

  test("reader text is one prefixed line, so it can never open a shell or slash command", () => {
    expect(readerMessage("!ls -la\n/permissions")).toBe(
      "Reader: !ls -la /permissions",
    );
    expect(readerMessage("  hello  ")).toBe("Reader: hello");
  });
});

const rerunStep =
  "rerun: bun test apps/books-web/tests/agent-transcript.test.ts";

function asked(uuid: string, text: string): string {
  return line({ type: "user", uuid, message: { content: `Reader: ${text}` } });
}

function calls(uuid: string, id: string, name: string, input: unknown) {
  return line({
    type: "assistant",
    uuid,
    message: { content: [{ type: "tool_use", id, name, input }] },
  });
}

function answered(uuid: string, id: string, payload: unknown): string {
  return line({
    type: "user",
    uuid,
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: id,
          content: [{ type: "text", text: JSON.stringify(payload) }],
        },
      ],
    },
  });
}

function stepOf(lines: readonly string[]) {
  return transcriptStep(lines.join("\n"));
}

describe("the librarian's current step comes from the transcript", () => {
  test("an empty transcript has no step", () => {
    expect(stepOf([]), rerunStep).toBeNull();
  });

  test("a new question is being read", () => {
    expect(stepOf([asked("u1", "breath")]), rerunStep).toBe(
      "Reading your request.",
    );
  });

  test("a search in flight names its query", () => {
    const lines = [
      asked("u1", "breath"),
      calls("a1", "t1", "mcp__books__search_catalog", { query: "Breath" }),
    ];
    expect(stepOf(lines), rerunStep).toBe(
      "Searching the catalogue for “Breath”.",
    );
  });

  test("a finished search counts its matches", () => {
    const lines = [
      asked("u1", "breath"),
      calls("a1", "t1", "mcp__books__search_catalog", { query: "Breath" }),
      answered("u2", "t1", { query: "Breath", total: 1234, results: [] }),
    ];
    expect(stepOf(lines), rerunStep).toBe("Looking through 1,234 matches.");
  });

  test("a record check and a download each say what they do", () => {
    const record = [
      asked("u1", "breath"),
      calls("a1", "t1", "mcp__books__get_catalog_record", { md5: "x" }),
    ];
    const download = [
      asked("u1", "breath"),
      calls("a1", "t2", "mcp__books__download_library_file", { md5: "x" }),
    ];
    expect([stepOf(record), stepOf(download)], rerunStep).toEqual([
      "Checking a catalogue record.",
      "Fetching the book.",
    ]);
  });

  test("a later question starts the steps again", () => {
    const lines = [
      asked("u1", "breath"),
      calls("a1", "t1", "mcp__books__search_catalog", { query: "Breath" }),
      answered("u2", "t1", { query: "Breath", total: 3, results: [] }),
      asked("u3", "the rider"),
    ];
    expect(stepOf(lines), rerunStep).toBe("Reading your request.");
  });

  test("a tool the page does not know still shows the librarian is busy", () => {
    const lines = [
      asked("u1", "breath"),
      calls("a1", "t1", "mcp__books__list_pending_downloads", {}),
    ];
    expect(stepOf(lines), rerunStep).toBe("Working on your request.");
  });
});
