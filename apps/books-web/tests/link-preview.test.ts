import { describe, expect, test } from "bun:test";
import type { BookCard } from "../src/book-card";
import { linkPreviewResponse } from "../src/link-preview.server";

type PreviewSources = NonNullable<Parameters<typeof linkPreviewResponse>[2]>;

const rerun = "rerun: bun test apps/books-web/tests/link-preview.test.ts";
const origin = "https://bestiebot.example.com";
const md5 = "099db5cce2003bee0f507a99ed74e1a4";
const messages =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0";
const safari =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const book: BookCard = {
  id: `md5:${md5}`,
  md5,
  title: 'Mother Love: "Ups" & <Downs>',
  author: "Strang, Melanie",
  year: null,
  format: "epub",
  sizeBytes: null,
  languages: ["en"],
};

type Asked = { books: string[]; covers: string[][] };

function sources(found: BookCard | null): [PreviewSources, Asked] {
  const asked: Asked = { books: [], covers: [] };
  return [
    {
      book: async (wanted) => {
        asked.books.push(wanted);
        return found;
      },
      cover: async (wanted, title, author) => {
        asked.covers.push([wanted, title, author]);
        return new Response("jpeg", {
          headers: { "Content-Type": "image/jpeg" },
        });
      },
    },
    asked,
  ];
}

function ask(path: string, userAgent: string, method = "GET"): Request {
  return new Request(`http://127.0.0.1:3018${path}`, {
    method,
    headers: { "user-agent": userAgent },
  });
}

function metaOf(html: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const tag of html.matchAll(
    /<meta property="([^"]+)" content="([^"]*)">/g,
  )) {
    const [, name, value] = tag;
    if (name !== undefined && value !== undefined) found[name] = value;
  }
  return found;
}

describe("a shared book link", () => {
  test("gives a link previewer the book's title, author and cover", async () => {
    const [given, asked] = sources(book);
    const answer = await linkPreviewResponse(
      ask(`/share/${md5}`, messages),
      origin,
      given,
    );
    const html = (await answer?.text()) ?? "";
    expect(
      [
        answer?.status,
        answer?.headers.get("content-type"),
        metaOf(html),
        asked,
      ],
      rerun,
    ).toEqual([
      200,
      "text/html; charset=utf-8",
      {
        "og:type": "book",
        "og:site_name": "Bestie Books",
        "og:title": "Mother Love: &quot;Ups&quot; &amp; &lt;Downs&gt;",
        "og:description": "by Melanie Strang, from Bestie Books",
        "og:url": `${origin}/works/${md5}`,
        "og:image": `${origin}/share/${md5}/cover.jpg`,
        "twitter:card": "summary_large_image",
      },
      { books: [md5], covers: [] },
    ]);
  });

  test("names the book by its shown title, not its search words", async () => {
    const [given] = sources({
      ...book,
      title:
        "2020 GREATEST POP PIANO SHEET MUSIC BOOK: Songbooks For Piano - Piano Music - Sheet Music - Gift - Keyboard - Score",
    });
    const answer = await linkPreviewResponse(
      ask(`/share/${md5}`, messages),
      origin,
      given,
    );
    expect(metaOf((await answer?.text()) ?? "")["og:title"], rerun).toBe(
      "2020 Greatest Pop Piano Sheet Music Book",
    );
  });

  test("sends a person straight to the signed-in book page", async () => {
    const [given, asked] = sources(book);
    const answer = await linkPreviewResponse(
      ask(`/share/${md5}`, safari),
      origin,
      given,
    );
    expect(
      [answer?.status, answer?.headers.get("location"), asked],
      rerun,
    ).toEqual([302, `${origin}/works/${md5}`, { books: [], covers: [] }]);
  });

  test("serves the cover found by the book's title and author", async () => {
    const [given, asked] = sources(book);
    const answer = await linkPreviewResponse(
      ask(`/share/${md5}/cover.jpg`, messages),
      origin,
      given,
    );
    expect([answer?.status, await answer?.text(), asked], rerun).toEqual([
      200,
      "jpeg",
      {
        books: [md5],
        covers: [[md5, 'Mother Love: "Ups" & <Downs>', "Melanie Strang"]],
      },
    ]);
  });

  test("answers 404 for a book the catalogue does not know", async () => {
    const [given] = sources(null);
    const answer = await linkPreviewResponse(
      ask(`/share/${md5}`, messages),
      origin,
      given,
    );
    expect(answer?.status, rerun).toBe(404);
  });

  test("refuses anything but reading", async () => {
    const [given, asked] = sources(book);
    const answer = await linkPreviewResponse(
      ask(`/share/${md5}`, messages, "POST"),
      origin,
      given,
    );
    expect([answer?.status, asked], rerun).toEqual([
      405,
      { books: [], covers: [] },
    ]);
  });

  test("leaves every other address to the sign-in check", async () => {
    const [given, asked] = sources(book);
    const answers = await Promise.all(
      [
        `/works/${md5}`,
        `/share/${md5.toUpperCase()}`,
        `/share/${md5.slice(1)}`,
        `/share/${md5}/other.jpg`,
        `/share/${md5}/`,
        "/share/",
      ].map((path) => linkPreviewResponse(ask(path, messages), origin, given)),
    );
    expect([answers, asked], rerun).toEqual([
      [null, null, null, null, null, null],
      { books: [], covers: [] },
    ]);
  });
});
