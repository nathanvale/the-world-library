import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { catalogRecord, isRecord } from "./book-card";
import { titleKey } from "./book-work";
import {
  bookEngineSettingsFromEnvironment,
  createBookEngine,
} from "./book-engine.server";
import { booksWebState } from "./state-folder.server";

const md5Pattern = /^[0-9a-f]{32}$/;
const isbnPattern = /^(?:\d{9}[\dX]|\d{13})$/;
const mostEditions = 4;
const mostLinks = 3;
const mostLetters = 200;

export type CoverSettings = {
  readonly folder: string;
  readonly record: (md5: string) => Promise<unknown>;
  readonly fetch: (url: string) => Promise<Response>;
};

type CoverRequest = {
  readonly editions: readonly string[];
  readonly title: string;
  readonly author: string;
};

export function coverRequest(
  md5: string,
  query: URLSearchParams,
): CoverRequest | null {
  const also = (query.get("also") ?? "")
    .split(",")
    .filter((each) => each.length > 0);
  const editions = [md5, ...also];
  const title = (query.get("title") ?? "").trim();
  const author = (query.get("author") ?? "").trim();
  if (editions.length > mostEditions) return null;
  if (title.length > mostLetters || author.length > mostLetters) return null;
  if (!editions.every((each) => md5Pattern.test(each))) return null;
  return { editions, title, author };
}

function isbnsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (isbn): isbn is string =>
      typeof isbn === "string" && isbnPattern.test(isbn),
  );
}

function recordIsbns(record: unknown): string[] {
  const identifiers = catalogRecord(record).identifiers;
  if (!isRecord(identifiers)) return [];
  return [...isbnsOf(identifiers.isbn13), ...isbnsOf(identifiers.isbn10)].slice(
    0,
    mostLinks,
  );
}

function openLibraryCover(isbn: string): string {
  return `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
}

function googleBooksCover(isbn: string): string {
  return `https://books.google.com/books/content?vid=ISBN${isbn}&printsec=frontcover&img=1&zoom=1&fife=w480-h720`;
}

export function coverLinks(record: unknown): string[] {
  return recordIsbns(record).map(openLibraryCover);
}

function sameTitle(ours: string, theirs: string): boolean {
  const [short, long] = [titleKey(ours), titleKey(theirs)].sort(
    (a, b) => a.length - b.length,
  );
  if (short === undefined || long === undefined || short.length === 0) {
    return false;
  }
  return long === short || long.startsWith(`${short} `);
}

export function searchCoverLink(reply: unknown, title: string): string | null {
  const docs = isRecord(reply) && Array.isArray(reply.docs) ? reply.docs : [];
  for (const doc of docs) {
    if (!isRecord(doc) || typeof doc.title !== "string") continue;
    const cover = doc.cover_i;
    if (typeof cover !== "number" || !Number.isInteger(cover) || cover < 1) {
      continue;
    }
    if (sameTitle(title, doc.title)) {
      return `https://covers.openlibrary.org/b/id/${String(cover)}-M.jpg?default=false`;
    }
  }
  return null;
}

type Looked = "found" | "none" | "unsure";

function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length > 4;
}

async function fetchCover(
  link: string,
  path: string,
  settings: CoverSettings,
): Promise<Looked> {
  const fetched = await settings.fetch(link);
  if (fetched.status === 404) return "none";
  if (!fetched.ok) return "unsure";
  const bytes = await fetched.bytes();
  if (!isJpeg(bytes)) return "none";
  await Bun.write(path, bytes);
  return "found";
}

async function editionIsbns(
  editions: readonly string[],
  settings: CoverSettings,
): Promise<string[]> {
  const isbns: string[] = [];
  for (const md5 of editions) {
    isbns.push(...recordIsbns(await settings.record(md5)));
  }
  return [...new Set(isbns)];
}

async function lookAt(
  links: readonly string[],
  path: string,
  settings: CoverSettings,
): Promise<Looked> {
  let looked: Looked = "none";
  for (const link of links) {
    const result = await fetchCover(link, path, settings);
    if (result === "found") return result;
    if (result === "unsure") looked = result;
  }
  return looked;
}

async function lookByTitle(
  request: CoverRequest,
  path: string,
  settings: CoverSettings,
): Promise<Looked> {
  if (request.title.length === 0) return "none";
  const query = new URLSearchParams({
    title: request.title,
    author: request.author,
    limit: "5",
    fields: "title,cover_i",
  });
  const searched = await settings.fetch(
    `https://openlibrary.org/search.json?${query.toString()}`,
  );
  if (!searched.ok) return "unsure";
  const link = searchCoverLink(await searched.json(), request.title);
  return link === null ? "none" : fetchCover(link, path, settings);
}

export async function bookCover(
  request: CoverRequest,
  settings: CoverSettings,
): Promise<string | null> {
  const [first] = request.editions;
  if (first === undefined) return null;
  const path = join(settings.folder, `${first}.jpg`);
  const none = join(settings.folder, `${first}.none`);
  if (await Bun.file(path).exists()) return path;
  if (await Bun.file(none).exists()) return null;
  await mkdir(settings.folder, { recursive: true, mode: 0o700 });
  const isbns = await editionIsbns(request.editions, settings);
  const looked: Looked[] = [];
  for (const look of [
    () => lookAt(isbns.map(openLibraryCover), path, settings),
    () => lookByTitle(request, path, settings),
    () => lookAt(isbns.map(googleBooksCover), path, settings),
  ]) {
    const result = await look();
    if (result === "found") return path;
    looked.push(result);
  }
  if (looked.every((result) => result === "none")) await Bun.write(none, "");
  return null;
}

function settingsFromEnvironment(): CoverSettings {
  const engine = createBookEngine(bookEngineSettingsFromEnvironment());
  return {
    folder: join(booksWebState(), "covers"),
    record: (md5) => engine.record(md5),
    fetch: (url) =>
      fetch(url, {
        signal: AbortSignal.timeout(8000),
        headers: { "User-Agent": "books-web cover lookup" },
      }),
  };
}

export function coverResponse(path: string | null): Response {
  if (path === null) {
    return new Response("No cover for this book", {
      status: 404,
      headers: { "Cache-Control": "private, no-cache" },
    });
  }
  return new Response(Bun.file(path), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=2592000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function bookCoverResponse(
  request: CoverRequest,
): Promise<Response> {
  return coverResponse(await bookCover(request, settingsFromEnvironment()));
}
