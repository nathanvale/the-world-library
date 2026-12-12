import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  bookFileRequest,
  bookFileResponse,
  formatOfBytes,
  requestForFormat,
} from "../src/book-file.server";
import { testFolder } from "./support/test-folder";

const rerun = "rerun: bun test apps/books-web/tests/book-file-format.test.ts";
const md5 = "a43fcabf231b3e018de2b69f2dd2e9f8";
const pdfBytes = new TextEncoder().encode("%PDF-1.5\n%scanned pages\n");

function epubBytes(mimetype: string): Uint8Array {
  const head = new Uint8Array(30);
  head.set([0x50, 0x4b, 0x03, 0x04]);
  const name = new TextEncoder().encode("mimetype");
  const body = new TextEncoder().encode(mimetype);
  const all = new Uint8Array(head.length + name.length + body.length);
  all.set(head);
  all.set(name, head.length);
  all.set(body, head.length + name.length);
  return all;
}

function asked(name: string) {
  const wanted = bookFileRequest(
    md5,
    new URLSearchParams({ name, as: "save" }),
  );
  if (wanted === null) throw new Error(`no request for ${name}`);
  return wanted;
}

let home = "";
const kept = process.env.XDG_STATE_HOME;

beforeAll(() => {
  home = testFolder("books-web-file-format-");
  process.env.XDG_STATE_HOME = join(home, "state");
});

afterAll(async () => {
  if (kept === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = kept;
  await rm(home, { recursive: true, force: true });
});

describe("a book file's real format", () => {
  test("is read from its first bytes, not from the catalogue's label", () => {
    expect(
      [
        formatOfBytes(pdfBytes),
        formatOfBytes(epubBytes("application/epub+zip")),
        formatOfBytes(epubBytes("application/zip")),
        formatOfBytes(new TextEncoder().encode("<html>")),
        formatOfBytes(new Uint8Array()),
      ],
      rerun,
    ).toEqual(["pdf", "epub", null, null, null]);
  });

  test("renames the file only when the real format differs and is known", () => {
    const epub = asked("books-web-the-jazz-piano-book-a43fcabf.epub");
    expect(
      [
        requestForFormat(epub, "pdf"),
        requestForFormat(epub, "epub"),
        requestForFormat(epub, null),
      ].map(({ name, format }) => [name, format]),
      rerun,
    ).toEqual([
      ["books-web-the-jazz-piano-book-a43fcabf.pdf", "pdf"],
      ["books-web-the-jazz-piano-book-a43fcabf.epub", "epub"],
      ["books-web-the-jazz-piano-book-a43fcabf.epub", "epub"],
    ]);
  });

  test("a PDF the catalogue calls EPUB is served as a PDF", async () => {
    const files = join(home, "state/nathanvale.com/books-web/files");
    await mkdir(files, { recursive: true });
    await Bun.write(join(files, `${md5}.epub`), pdfBytes);
    const { response, served } = await bookFileResponse(
      asked("books-web-the-jazz-piano-book-a43fcabf.epub"),
    );
    expect(
      [
        response.headers.get("content-type"),
        response.headers.get("content-disposition"),
        served.name,
        await response.text(),
      ],
      rerun,
    ).toEqual([
      "application/pdf",
      'attachment; filename="books-web-the-jazz-piano-book-a43fcabf.pdf"',
      "books-web-the-jazz-piano-book-a43fcabf.pdf",
      "%PDF-1.5\n%scanned pages\n",
    ]);
  });
});
