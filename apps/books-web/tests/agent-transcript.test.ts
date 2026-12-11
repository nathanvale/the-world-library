import { describe, expect, test } from "bun:test";
import { readerMessage, transcriptMessages } from "../src/agent-transcript";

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
