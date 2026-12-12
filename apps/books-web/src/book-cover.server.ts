import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "./book-card";
import {
  bookEngineSettingsFromEnvironment,
  createBookEngine,
} from "./book-engine.server";
import { booksWebState } from "./state-folder.server";

const md5Pattern = /^[0-9a-f]{32}$/;
const isbnPattern = /^(?:\d{9}[\dX]|\d{13})$/;
const mostEditions = 4;
const mostLinks = 3;

export type CoverSettings = {
  readonly folder: string;
  readonly record: (md5: string) => Promise<unknown>;
  readonly fetch: (url: string) => Promise<Response>;
};

export function coverRequest(
  md5: string,
  query: URLSearchParams,
): readonly string[] | null {
  const also = (query.get("also") ?? "")
    .split(",")
    .filter((each) => each.length > 0);
  const editions = [md5, ...also];
  if (editions.length > mostEditions) return null;
  return editions.every((each) => md5Pattern.test(each)) ? editions : null;
}

function isbnsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (isbn): isbn is string =>
      typeof isbn === "string" && isbnPattern.test(isbn),
  );
}

export function coverLinks(record: unknown): string[] {
  const identifiers = isRecord(record) ? record.identifiers : undefined;
  if (!isRecord(identifiers)) return [];
  return [...isbnsOf(identifiers.isbn13), ...isbnsOf(identifiers.isbn10)]
    .slice(0, mostLinks)
    .map(
      (isbn) =>
        `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`,
    );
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

async function lookFor(
  editions: readonly string[],
  path: string,
  settings: CoverSettings,
): Promise<Looked> {
  let looked: Looked = "none";
  for (const md5 of editions) {
    for (const link of coverLinks(await settings.record(md5))) {
      const result = await fetchCover(link, path, settings);
      if (result === "found") return result;
      if (result === "unsure") looked = result;
    }
  }
  return looked;
}

export async function bookCover(
  editions: readonly string[],
  settings: CoverSettings,
): Promise<string | null> {
  const [first] = editions;
  if (first === undefined) return null;
  const path = join(settings.folder, `${first}.jpg`);
  const none = join(settings.folder, `${first}.none`);
  if (await Bun.file(path).exists()) return path;
  if (await Bun.file(none).exists()) return null;
  await mkdir(settings.folder, { recursive: true, mode: 0o700 });
  const looked = await lookFor(editions, path, settings);
  if (looked === "found") return path;
  if (looked === "none") await Bun.write(none, "");
  return null;
}

function settingsFromEnvironment(): CoverSettings {
  const engine = createBookEngine(bookEngineSettingsFromEnvironment());
  return {
    folder: join(booksWebState(), "covers"),
    record: (md5) => engine.record(md5),
    fetch: (url) => fetch(url, { signal: AbortSignal.timeout(8000) }),
  };
}

export async function bookCoverResponse(
  editions: readonly string[],
): Promise<Response> {
  const path = await bookCover(editions, settingsFromEnvironment());
  if (path === null) {
    return new Response("No cover for this book", {
      status: 404,
      headers: { "Cache-Control": "private, max-age=3600" },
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
