import type { BookCard } from "./book-card";
import { bookWorks } from "./book-work";
import { shownTitle, titleLine } from "./book-title";

type LinkPreviewRoute = {
  readonly md5: string;
  readonly part: "page" | "cover";
};

const previewRoute = /^\/share\/([0-9a-f]{32})(\/cover\.jpg)?$/;
const previewUserAgents =
  /facebookexternalhit|Twitterbot|Slackbot|WhatsApp|Discordbot|TelegramBot|LinkedInBot|Applebot|Googlebot|bingbot|redditbot|Embedly|iMessage/i;

export function previewPageRoute(md5: string): string {
  return `/share/${md5}`;
}

export function readLinkPreviewRoute(
  pathname: string,
): LinkPreviewRoute | null {
  const found = previewRoute.exec(pathname);
  const md5 = found?.[1];
  if (md5 === undefined) return null;
  return { md5, part: found?.[2] === undefined ? "page" : "cover" };
}

export function isLinkPreview(userAgent: string): boolean {
  return previewUserAgents.test(userAgent);
}

const escapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escaped(text: string): string {
  return text.replace(/[&<>"']/g, (letter) => escapes[letter] ?? letter);
}

type PreviewWork = {
  readonly title: string;
  readonly author: string;
};

export function previewWork(book: BookCard): PreviewWork {
  const work = bookWorks([book])[0];
  return {
    title: work?.title ?? book.title,
    author: work?.author ?? book.author,
  };
}

export function linkPreviewPage(book: BookCard, origin: string): string {
  const work = previewWork(book);
  const title = titleLine(shownTitle(work.title));
  const { author } = work;
  const md5 = book.md5 ?? "";
  const page = `${origin}/works/${md5}`;
  const cover = `${origin}${previewPageRoute(md5)}/cover.jpg`;
  const byline = author.length > 0 ? `by ${author}` : "A book";
  const tags = [
    ["og:type", "book"],
    ["og:site_name", "Bestie Books"],
    ["og:title", title],
    ["og:description", `${byline}, from Bestie Books`],
    ["og:url", page],
    ["og:image", cover],
    ["twitter:card", "summary_large_image"],
  ]
    .map(
      ([name, value]) =>
        `<meta property="${name}" content="${escaped(value ?? "")}">`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escaped(title)} · Bestie Books</title>
<meta name="robots" content="noindex">
${tags}
</head>
<body>
<p><a href="${escaped(page)}">${escaped(title)}</a> ${escaped(byline)}</p>
</body>
</html>
`;
}
