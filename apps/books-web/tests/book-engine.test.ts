import { describe, expect, test } from "bun:test";
import {
  downloadFileName,
  parseBookSearch,
  readableSize,
} from "../src/book-card";
import { type EngineFetch, createBookEngine } from "../src/book-engine.server";

type SentRequest = { readonly url: string; readonly init: RequestInit };

function engineReplying(reply: unknown, status = 200) {
  const sent: SentRequest[] = [];
  const fetchReply: EngineFetch = (url, init) => {
    sent.push({ url, init });
    return Promise.resolve(Response.json(reply, { status }));
  };
  const engine = createBookEngine({
    url: "https://engine.test/mcp",
    key: "test-key",
    fetch: fetchReply,
  });
  return { engine, sent };
}

const nigella = {
  id: "md5:04cefa6a0000000000000000000000aa",
  md5: "04cefa6a0000000000000000000000aa",
  title: "Nigella Express",
  author: "Nigella Lawson",
  year: "2007",
  extension: "pdf",
  filesize_bytes: 243_761,
};

describe("book engine", () => {
  test("download returns the signed file link", async () => {
    const { engine } = engineReplying({
      result: {
        structuredContent: {
          md5: nigella.md5,
          bytes: 243_761,
          file_url: "https://engine.test/files/a.pdf?exp=1&sig=x",
        },
      },
    });

    await expect(
      engine.download(nigella.md5, "books-web-a.pdf"),
    ).resolves.toEqual({
      md5: nigella.md5,
      sizeBytes: 243_761,
      fileUrl: "https://engine.test/files/a.pdf?exp=1&sig=x",
    });
  });

  test("a tool refusal becomes an error naming the tool", async () => {
    const { engine } = engineReplying({
      result: { isError: true, structuredContent: { error: "no quota" } },
    });

    await expect(
      engine.download(nigella.md5, "books-web-a.pdf"),
    ).rejects.toThrow("download_library_file refused");
  });

  test("download sends a bearer-authorised download_library_file call", async () => {
    const { engine, sent } = engineReplying({
      result: {
        structuredContent: {
          md5: nigella.md5,
          bytes: 1,
          file_url: "https://engine.test/files/a.pdf",
        },
      },
    });

    await engine.download(nigella.md5, "books-web-a.pdf");

    const request = sent[0];
    expect(request?.url).toBe("https://engine.test/mcp");
    expect(new Headers(request?.init.headers).get("Authorization")).toBe(
      "Bearer test-key",
    );
    expect(JSON.parse(String(request?.init.body))).toMatchObject({
      method: "tools/call",
      params: {
        name: "download_library_file",
        arguments: { md5: nigella.md5, out: "books-web-a.pdf" },
      },
    });
  });

  test("an HTTP failure becomes an error with the status", async () => {
    const { engine } = engineReplying({}, 401);

    await expect(
      engine.download(nigella.md5, "books-web-a.pdf"),
    ).rejects.toThrow("HTTP 401");
  });
});

describe("book card", () => {
  test("results without an id are dropped and missing fields get plain words", () => {
    const search = parseBookSearch({
      query: "x",
      total: 2,
      results: [{ title: "no id" }, { id: "md5:1", extension: "pdf" }],
    });

    expect(search.books).toEqual([
      {
        id: "md5:1",
        md5: null,
        title: "Untitled",
        author: "Unknown author",
        year: null,
        format: "pdf",
        sizeBytes: null,
        languages: [],
      },
    ]);
  });

  test("every result is kept, with its languages, for the page to filter", () => {
    const search = parseBookSearch({
      query: "breath",
      total: 3,
      results: [
        { id: "epub-en", extension: "epub", languages: ["en", 7] },
        { id: "mobi-fr", extension: "mobi", languages: ["fr"] },
        { id: "bare" },
      ],
    });
    expect(
      search.books.map((book) => [book.id, book.format, book.languages]),
      "rerun: bun test apps/books-web/tests/book-engine.test.ts",
    ).toEqual([
      ["epub-en", "epub", ["en"]],
      ["mobi-fr", "mobi", ["fr"]],
      ["bare", null, []],
    ]);
  });

  test("sizes read in binary units", () => {
    expect(readableSize(243_761)).toBe("238.0 KB");
    expect(readableSize(512)).toBe("512 B");
    expect(readableSize(null)).toBe("size unknown");
  });

  test("download names are flat, lowercase and keep the format", () => {
    expect(
      downloadFileName({
        id: nigella.id,
        md5: nigella.md5,
        title: "Nigella Express: Good Food, Fast!",
        author: "",
        year: null,
        format: "epub",
        sizeBytes: null,
        languages: ["en"],
      }),
    ).toBe("books-web-nigella-express-good-food-fast-04cefa6a.epub");
  });

  test("download names leave out a subtitle of search words", () => {
    expect(
      downloadFileName({
        id: nigella.id,
        md5: nigella.md5,
        title:
          "2020 GREATEST POP PIANO SHEET MUSIC BOOK: Songbooks For Piano - Piano Music - Sheet Music - Gift - Keyboard - Score",
        author: "",
        year: null,
        format: "epub",
        sizeBytes: null,
        languages: ["en"],
      }),
    ).toBe("books-web-2020-greatest-pop-piano-sheet-music-book-04cefa6a.epub");
  });
});
