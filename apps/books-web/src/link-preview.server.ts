import type { BookCard } from "./book-card";
import { bookCoverResponse } from "./book-cover.server";
import { bookPageFromEnvironment } from "./book-page.server";
import {
  isLinkPreview,
  linkPreviewPage,
  readLinkPreviewRoute,
  previewWork,
} from "./link-preview";

type PreviewSources = {
  readonly book: (md5: string) => Promise<BookCard | null>;
  readonly cover: (
    md5: string,
    title: string,
    author: string,
  ) => Promise<Response>;
};

const previewLifetimeSeconds = 3600;

const sourcesFromEnvironment: PreviewSources = {
  book: bookPageFromEnvironment,
  cover: (md5, title, author) =>
    bookCoverResponse({ editions: [md5], title, author }),
};

export async function linkPreviewResponse(
  request: Request,
  publicOrigin: string,
  sources: PreviewSources = sourcesFromEnvironment,
): Promise<Response | null> {
  const ask = readLinkPreviewRoute(new URL(request.url).pathname);
  if (ask === null) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Only GET", { status: 405 });
  }
  const page = `${publicOrigin}/works/${ask.md5}`;
  const userAgent = request.headers.get("user-agent") ?? "";
  if (ask.part === "page" && !isLinkPreview(userAgent)) {
    return Response.redirect(page, 302);
  }
  const book = await sources.book(ask.md5);
  if (book === null) return new Response("Unknown book", { status: 404 });
  if (ask.part === "cover") {
    const { title, author } = previewWork(book);
    return sources.cover(ask.md5, title, author);
  }
  return new Response(linkPreviewPage(book, publicOrigin), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": `public, max-age=${String(previewLifetimeSeconds)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
