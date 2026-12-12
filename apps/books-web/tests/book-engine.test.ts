import { describe, expect, test } from "bun:test";
import {
  downloadFileName,
  filterWords,
  parseBookFilter,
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
      },
    ]);
  });

  test("only English EPUB and PDF books are shown", () => {
    const search = parseBookSearch({
      query: "breath",
      total: 7,
      results: [
        { id: "epub-en", extension: "epub", languages: ["en"] },
        { id: "pdf-en-fr", extension: "PDF", languages: ["fr", "en"] },
        { id: "pdf-unlisted", extension: "pdf", languages: [] },
        { id: "mobi-en", extension: "mobi", languages: ["en"] },
        { id: "epub-fr", extension: "epub", languages: ["fr"] },
        { id: "no-format", languages: ["en"] },
        { id: "epub-en-gb", extension: "epub", languages: ["en-GB"] },
      ],
    });
    expect(
      search.books.map((book) => book.id),
      "rerun: bun test apps/books-web/tests/book-engine.test.ts",
    ).toEqual(["epub-en", "pdf-en-fr", "pdf-unlisted", "epub-en-gb"]);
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
      }),
    ).toBe("books-web-nigella-express-good-food-fast-04cefa6a.epub");
  });
});

describe("the page shows what the search asked for", () => {
  const rerunFilter =
    "rerun: bun test apps/books-web/tests/book-engine.test.ts";
  const results = [
    { id: "epub-en", extension: "epub", languages: ["en"] },
    { id: "mobi-en", extension: "mobi", languages: ["en"] },
    { id: "epub-fr", extension: "epub", languages: ["fr"] },
  ];
  const content = { query: "breath", total: 3, results };

  test("a search call's arguments become the filter", () => {
    expect(
      [
        parseBookFilter({ query: "x", language: "en", extension: "epub,pdf" }),
        parseBookFilter({ query: "x", language: "EN", extension: " PDF " }),
        parseBookFilter({ query: "x" }),
        parseBookFilter(undefined),
      ],
      rerunFilter,
    ).toEqual([
      { language: "en", formats: ["epub", "pdf"] },
      { language: "en", formats: ["pdf"] },
      { language: null, formats: [] },
      { language: null, formats: [] },
    ]);
  });

  test("a search widened to every format shows every English format", () => {
    const search = parseBookSearch(content, { language: "en", formats: [] });
    expect(
      { ids: search.books.map((book) => book.id), filter: search.filter },
      rerunFilter,
    ).toEqual({
      ids: ["epub-en", "mobi-en"],
      filter: { language: "en", formats: [] },
    });
  });

  test("a search widened to every language shows every EPUB and PDF", () => {
    const search = parseBookSearch(content, {
      language: null,
      formats: ["epub", "pdf"],
    });
    expect(
      search.books.map((book) => book.id),
      rerunFilter,
    ).toEqual(["epub-en", "epub-fr"]);
  });

  test("the filter reads in plain words", () => {
    expect(
      [
        filterWords({ language: "en", formats: ["epub", "pdf"] }),
        filterWords({ language: "fr", formats: [] }),
        filterWords({ language: null, formats: ["pdf"] }),
        filterWords({ language: null, formats: [] }),
      ],
      rerunFilter,
    ).toEqual([
      ["English", "EPUB", "PDF"],
      ["FR", "Every format"],
      ["Every language", "PDF"],
      ["Every language", "Every format"],
    ]);
  });
});
