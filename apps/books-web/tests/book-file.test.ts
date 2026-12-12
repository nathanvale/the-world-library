import { describe, expect, test } from "bun:test";
import {
  type BookCard,
  bookFileRoute,
  fileLinkRoute,
  isDownloadBook,
  isReadableBook,
} from "../src/book-card";
import { parseFetchEvent } from "../src/book-fetch";
import {
  bookFileEvents,
  bookFileRequest,
  engineFileLink,
  oncePerKey,
  readerMessage,
  serverTiming,
} from "../src/book-file.server";

const md5 = "04cefa6a0000000000000000000000aa";
const book: BookCard = {
  id: `md5:${md5}`,
  md5,
  title: "Nigella Express",
  author: "Nigella Lawson",
  year: "2007",
  format: "pdf",
  sizeBytes: 243_761,
  languages: ["en"],
};

function requestFor(address: string) {
  const url = new URL(address, "http://books.test");
  return bookFileRequest(
    url.pathname.split("/").at(-1) ?? "",
    url.searchParams,
  );
}

describe("book file", () => {
  test("a card's read route asks books-web for the file inline, by md5 and name", () => {
    expect(requestFor(bookFileRoute(book, "read"))).toEqual({
      md5,
      name: "books-web-nigella-express-04cefa6a.pdf",
      format: "pdf",
      inline: true,
      signed: null,
    });
  });

  test("a card's save route asks for an attachment", () => {
    expect(requestFor(bookFileRoute(book, "save"))?.inline).toBe(false);
  });

  test("refuses a bad md5 or a file name with a path in it", () => {
    expect(requestFor(`/books/not-an-md5?name=books-web-a.pdf`)).toBeNull();
    expect(requestFor(`/books/${md5}?name=..%2F..%2Fetc%2Fpasswd`)).toBeNull();
    expect(requestFor(`/books/${md5}?name=books-web-a/b.pdf`)).toBeNull();
  });

  test("a librarian's file link reuses its signed engine link instead of a new download", () => {
    const fileUrl =
      "https://books-mcp.nathanvale.com/files/Rhythms%20Of%20The%20Brain.epub?exp=1&sig=abc";
    const wanted = requestFor(fileLinkRoute({ md5, fileUrl, sizeBytes: 9 }));
    expect(wanted).toEqual({
      md5,
      name: "books-web-rhythms-of-the-brain.epub",
      format: "epub",
      inline: false,
      signed: fileUrl,
    });
    expect(engineFileLink(fileUrl)).toBe(fileUrl);
  });

  test("refuses a signed link that is not an engine file", () => {
    expect(() =>
      engineFileLink("https://example.com/files/book.epub?sig=abc"),
    ).toThrow("not from the library engine");
    expect(() =>
      engineFileLink("https://books-mcp.nathanvale.com/mcp?sig=abc"),
    ).toThrow("not from the library engine");
  });

  test("a PDF reads in the right column; an EPUB is handed to the device for Apple Books", () => {
    const epub: BookCard = { ...book, format: "epub" };
    expect([isReadableBook(book), isDownloadBook(book)]).toEqual([true, false]);
    expect([isReadableBook(epub), isDownloadBook(epub)]).toEqual([false, true]);
    expect(requestFor(bookFileRoute(epub, "save"))).toMatchObject({
      format: "epub",
      inline: false,
    });
  });

  test("a failed book shows the reader a plain next step, never the tool name, the error body or the MD5", () => {
    const shown = readerMessage(
      new Error(
        `download_library_file refused: {"error":"Destination path already exists: /x/books-web-a-${md5.slice(0, 8)}.pdf"}`,
      ),
    );
    expect(shown).toBe(
      "This book could not be fetched just now. Try again in a minute. If it fails again, ask the librarian for a different copy.",
    );
    expect(shown).not.toContain("download_library_file");
    expect(shown).not.toContain(md5.slice(0, 8));
  });

  test("a copy the library no longer has says so, and points at another edition", () => {
    const refused =
      'download_library_file refused: {"error":"Library host refused fast-download request (HTTP 404): Record not found","retryable":false}';
    expect(readerMessage(new Error(refused))).toBe(
      "The library no longer has this copy. Try another edition of the book.",
    );
    expect(readerMessage(new Error(refused.replace("404", "429")))).toContain(
      "Try again in a minute",
    );
  });

  test("an expired download link keeps its own plain next step", () => {
    const expired =
      "This download link has expired. Ask the librarian for the book again.";
    expect(readerMessage(new Error(expired))).toBe(expired);
  });
});

describe("one fetch per book at a time", () => {
  function slowWork() {
    const calls: ((value: string) => void)[] = [];
    const fails: ((error: Error) => void)[] = [];
    const work = () =>
      new Promise<string>((resolve, reject) => {
        calls.push(resolve);
        fails.push(reject);
      });
    return { calls, fails, work };
  }

  test("a second request while the first is running shares its result", async () => {
    const running = new Map<string, Promise<string>>();
    const { calls, work } = slowWork();
    const first = oncePerKey(running, "a", work);
    const second = oncePerKey(running, "a", work);
    calls[0]?.("the file");
    expect([await first, await second, calls.length]).toEqual([
      "the file",
      "the file",
      1,
    ]);
  });

  test("another book is fetched on its own", () => {
    const running = new Map<string, Promise<string>>();
    const { calls, work } = slowWork();
    void oncePerKey(running, "a", work);
    void oncePerKey(running, "b", work);
    expect(calls.length).toBe(2);
  });

  test("once a fetch has finished or failed, the next request starts a new one", async () => {
    const running = new Map<string, Promise<string>>();
    const { calls, fails, work } = slowWork();
    const first = oncePerKey(running, "a", work);
    calls[0]?.("done");
    await first;
    const second = oncePerKey(running, "a", work);
    fails[1]?.(new Error("refused"));
    await second.catch(() => undefined);
    void oncePerKey(running, "a", work);
    expect(calls.length).toBe(3);
  });
});

describe("what the Mini tells the page while it fetches", () => {
  async function linesOf(response: Response) {
    return (await response.text())
      .split("\n")
      .filter((line) => line.length > 0)
      .map(parseFetchEvent);
  }

  test("started is sent before the book has arrived, then ready with its size", async () => {
    let arrive: (file: { sizeBytes: number }) => void = () => undefined;
    const response = bookFileEvents(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    const reader = response.body?.getReader();
    const first = new TextDecoder().decode((await reader?.read())?.value);
    arrive({ sizeBytes: 2_049_548 });
    const second = new TextDecoder().decode((await reader?.read())?.value);
    expect({
      status: response.status,
      type: response.headers.get("Content-Type"),
      kept: response.headers.get("Cache-Control"),
      events: [first, second].map(parseFetchEvent),
    }).toEqual({
      status: 200,
      type: "application/x-ndjson; charset=utf-8",
      kept: "no-store",
      events: [{ kind: "started" }, { kind: "ready", sizeBytes: 2_049_548 }],
    });
  });

  test("a refusal becomes a failed line with the reader's message, never an error page", async () => {
    const quiet = console.error;
    console.error = () => undefined;
    const response = bookFileEvents(
      Promise.reject(new Error("refused (HTTP 404): Record not found")),
    );
    const events = await linesOf(response);
    console.error = quiet;
    expect({ status: response.status, events }).toEqual({
      status: 200,
      events: [
        { kind: "started" },
        {
          kind: "failed",
          message:
            "The library no longer has this copy. Try another edition of the book.",
        },
      ],
    });
  });

  test("timings are sent in the Server-Timing form, in whole milliseconds", () => {
    expect(
      serverTiming([
        { name: "library", ms: 5471.6 },
        { name: "copy", ms: 212.2 },
      ]),
    ).toBe("library;dur=5472, copy;dur=212");
  });
});
