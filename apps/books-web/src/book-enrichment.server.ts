import { setTimeout as delay } from "node:timers/promises";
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
const workPattern = /^OL\d+W$/;

type OpenLibraryWork = string & { readonly __brand: "OpenLibraryWork" };

function isOpenLibraryWork(value: unknown): value is OpenLibraryWork {
  return typeof value === "string" && workPattern.test(value);
}
const mostEditions = 4;
const mostLetters = 200;
const longestDescription = 1200;
const fewestRatings = 10;
const freshFor = 30 * 24 * 60 * 60 * 1000;
const openLibraryGap = 1000;
const openLibrary = "https://openlibrary.org";

export type Enrichment = {
  readonly description: string | null;
  readonly rating: { readonly average: number; readonly count: number } | null;
};

type EnrichmentRequest = {
  readonly editions: readonly string[];
  readonly title: string;
  readonly author: string;
};

type Settings = {
  readonly folder: string;
  readonly record: (md5: string) => Promise<unknown>;
  readonly fetch: (url: string) => Promise<Response>;
  readonly now: () => number;
  readonly wait: (milliseconds: number) => Promise<void>;
  readonly write: (path: string, text: string) => Promise<unknown>;
};

type Saved = { readonly savedAt: number; readonly enrichment: Enrichment };

type Ask = (path: string) => Promise<unknown>;

const nothing: Enrichment = { description: null, rating: null };

export function enrichmentRequest(input: unknown): EnrichmentRequest {
  const editions =
    isRecord(input) && Array.isArray(input.editions) ? input.editions : [];
  const title = isRecord(input) ? input.title : undefined;
  const author = isRecord(input) ? input.author : undefined;
  if (
    editions.length === 0 ||
    editions.length > mostEditions ||
    !editions.every((each) => typeof each === "string" && md5Pattern.test(each))
  ) {
    throw new Error("Unknown book");
  }
  if (
    typeof title !== "string" ||
    typeof author !== "string" ||
    title.length > mostLetters ||
    author.length > mostLetters
  ) {
    throw new Error("Unknown book");
  }
  return {
    editions: editions as string[],
    title: title.trim(),
    author: author.trim(),
  };
}

const named: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "…",
};

function readableText(raw: string): string {
  const plain = raw
    .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    )
    .replace(
      /&([a-z]+);/gi,
      (whole, name: string) => named[name.toLowerCase()] ?? whole,
    )
    .replace(/(\*\*|__)(?=\S)|(?<=\S)(\*\*|__)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= longestDescription) return plain;
  const cut = plain.slice(0, longestDescription);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

const fewestWords = 12;
const contentsMark = / -- /g;
const shelfNote = /\b\d+\s*cm\b|^\d+\s*(?:volumes?|v\.|p\.|pages)\b/i;
const sentenceEnd = /[.!?]["\u201d\u2019)]?(?:\s|$)/;

function echoesTitle(text: string, title: string): boolean {
  const titled = new Set(titleKey(title).split(" "));
  const opening = titleKey(text).split(" ").slice(0, fewestWords);
  const echoed = opening.filter((word) => titled.has(word)).length;
  return opening.length > 0 && echoed / opening.length >= 0.75;
}

function readsAsDescription(text: string, title: string): boolean {
  if (text.split(" ").length < fewestWords) return false;
  if (echoesTitle(text, title)) return false;
  if ((text.match(contentsMark) ?? []).length >= 2) return false;
  return !shelfNote.test(text) && sentenceEnd.test(text);
}

const fewestOpeningWords = 5;
const sentenceBreak = /([.!?])["\u201d\u2019)]?\s+(?=\S)/;

function brokenOpening(sentence: string): boolean {
  const words = sentence.split(" ").filter((word) => /\p{L}/u.test(word));
  const startsLower = /^\p{Ll}/u.test(sentence);
  return (
    startsLower || (words.length >= 2 && words.length < fewestOpeningWords)
  );
}

function wholeSentenceStart(text: string): string {
  let rest = text;
  for (;;) {
    const found = sentenceBreak.exec(rest);
    if (found === null || found[1] !== ".") return rest;
    if (!brokenOpening(rest.slice(0, found.index + 1))) return rest;
    rest = rest.slice(found.index + found[0].length);
  }
}

function descriptionOf(value: unknown, title: string): string | null {
  const raw = isRecord(value) ? value.value : value;
  if (typeof raw !== "string") return null;
  const readable = readableText(raw);
  if (shelfNote.test(readable)) return null;
  const text = wholeSentenceStart(readable);
  return readsAsDescription(text, title) ? text : null;
}

function workOf(
  records: readonly Record<string, unknown>[],
): OpenLibraryWork | null {
  for (const record of records) {
    const identifiers = record.identifiers;
    const keys =
      isRecord(identifiers) && Array.isArray(identifiers.open_library)
        ? identifiers.open_library
        : [];
    const work = keys.find(isOpenLibraryWork);
    if (work !== undefined) return work;
  }
  return null;
}

function openLibraryQueue(settings: Settings): Ask {
  let turn: Promise<unknown> = Promise.resolve();
  let last = Number.NEGATIVE_INFINITY;
  return (path) => {
    const asked = turn.then(async () => {
      const waited = last + openLibraryGap - settings.now();
      if (waited > 0) await settings.wait(waited);
      last = settings.now();
      const reply = await settings.fetch(`${openLibrary}${path}`);
      if (!reply.ok)
        throw new Error(`Open Library answered ${String(reply.status)}`);
      return reply.json() as Promise<unknown>;
    });
    turn = asked.catch(() => undefined);
    return asked;
  };
}

function surname(author: string): string {
  const words = titleKey(author).split(" ");
  return words.at(-1) ?? "";
}

async function workByTitle(
  request: EnrichmentRequest,
  ask: (path: string) => Promise<unknown>,
): Promise<OpenLibraryWork | null> {
  if (request.title.length === 0 || request.author.length === 0) return null;
  const query = new URLSearchParams({
    title: request.title,
    author: request.author,
    limit: "3",
    fields: "key,title,author_name",
  });
  const reply = await ask(`/search.json?${query.toString()}`);
  const docs = isRecord(reply) && Array.isArray(reply.docs) ? reply.docs : [];
  const family = surname(request.author);
  for (const doc of docs) {
    if (!isRecord(doc) || typeof doc.key !== "string") continue;
    const authors = Array.isArray(doc.author_name) ? doc.author_name : [];
    const sameAuthor = authors.some(
      (each) => typeof each === "string" && surname(each) === family,
    );
    const sameTitle =
      typeof doc.title === "string" &&
      titleKey(doc.title) === titleKey(request.title);
    const work = doc.key.replace("/works/", "");
    if (sameAuthor && sameTitle && isOpenLibraryWork(work)) return work;
  }
  return null;
}

function shownRating(value: unknown): Enrichment["rating"] {
  if (!isRecord(value)) return null;
  const { average, count } = value;
  if (typeof average !== "number" || typeof count !== "number") return null;
  if (count < fewestRatings || average <= 0 || average > 5) return null;
  return { average: Math.round(average * 10) / 10, count };
}

function ratingOf(reply: unknown): Enrichment["rating"] {
  return shownRating(isRecord(reply) ? reply.summary : undefined);
}

type Gathered = {
  readonly kind: "whole" | "partial";
  readonly enrichment: Enrichment;
};

async function gathered(
  request: EnrichmentRequest,
  settings: Settings,
  openLibraryAsk: Ask,
): Promise<Gathered> {
  let kind: Gathered["kind"] = "whole";
  const ask = async (path: string): Promise<unknown> => {
    try {
      return await openLibraryAsk(path);
    } catch (error) {
      kind = "partial";
      console.error(`books-web: enrichment ${path} failed:`, error);
      return null;
    }
  };
  const records = await Promise.all(
    request.editions.map(async (md5) =>
      catalogRecord(await settings.record(md5)),
    ),
  );
  const fromCatalog =
    records
      .map((record) => descriptionOf(record.description, request.title))
      .find((text) => text !== null) ?? null;
  const work = workOf(records) ?? (await workByTitle(request, ask));
  if (work === null) {
    return { kind, enrichment: { description: fromCatalog, rating: null } };
  }
  const description =
    fromCatalog ??
    descriptionOf(
      catalogRecord(await ask(`/works/${work}.json`)).description,
      request.title,
    );
  const rating = ratingOf(await ask(`/works/${work}/ratings.json`));
  return { kind, enrichment: { description, rating } };
}

function savedOf(text: string): Saved | null {
  try {
    const saved: unknown = JSON.parse(text);
    if (!isRecord(saved) || typeof saved.savedAt !== "number") return null;
    const enrichment = saved.enrichment;
    if (!isRecord(enrichment)) return null;
    const { description } = enrichment;
    if (description !== null && typeof description !== "string") return null;
    if (enrichment.rating !== null && shownRating(enrichment.rating) === null) {
      return null;
    }
    return {
      savedAt: saved.savedAt,
      enrichment: { description, rating: shownRating(enrichment.rating) },
    };
  } catch {
    return null;
  }
}

export function createEnrichment(
  settings: Settings,
): (request: EnrichmentRequest) => Promise<Enrichment> {
  const ask = openLibraryQueue(settings);
  const refreshing = new Map<string, Promise<Enrichment>>();

  function refreshed(
    request: EnrichmentRequest,
    path: string,
  ): Promise<Enrichment> {
    const already = refreshing.get(path);
    if (already !== undefined) return already;
    const next = gathered(request, settings, ask)
      .then(async ({ kind, enrichment }) => {
        if (kind === "partial") return enrichment;
        await mkdir(settings.folder, { recursive: true, mode: 0o700 });
        const saved: Saved = { savedAt: settings.now(), enrichment };
        await settings.write(path, JSON.stringify(saved));
        return enrichment;
      })
      .finally(() => refreshing.delete(path));
    refreshing.set(path, next);
    return next;
  }

  return async (request) => {
    const [first] = request.editions;
    if (first === undefined) return nothing;
    const path = join(settings.folder, `${first}.json`);
    const file = Bun.file(path);
    const saved = (await file.exists()) ? savedOf(await file.text()) : null;
    if (saved === null) return refreshed(request, path);
    if (settings.now() - saved.savedAt > freshFor) {
      refreshed(request, path).catch((error: unknown) => {
        console.error(`books-web: enrichment ${first} refresh failed:`, error);
      });
    }
    return saved.enrichment;
  };
}

export async function readEnrichments(
  md5s: readonly string[],
): Promise<[string, Enrichment][]> {
  const folder = join(booksWebState(), "enrichment");
  const found = await Promise.all(
    [...new Set(md5s)]
      .filter((md5) => md5Pattern.test(md5))
      .map(async (md5): Promise<[string, Enrichment][]> => {
        const file = Bun.file(join(folder, `${md5}.json`));
        if (!(await file.exists())) return [];
        const saved = savedOf(await file.text());
        return saved === null ? [] : [[md5, saved.enrichment]];
      }),
  );
  return found.flat();
}

let fromEnvironment:
  | ((request: EnrichmentRequest) => Promise<Enrichment>)
  | null = null;

export function enrichmentFromEnvironment(
  request: EnrichmentRequest,
): Promise<Enrichment> {
  fromEnvironment ??= enrichmentForThisServer();
  return fromEnvironment(request);
}

function enrichmentForThisServer(): (
  request: EnrichmentRequest,
) => Promise<Enrichment> {
  const engine = createBookEngine(bookEngineSettingsFromEnvironment());
  return createEnrichment({
    folder: join(booksWebState(), "enrichment"),
    record: (md5) => engine.record(md5),
    fetch: (url) =>
      fetch(url, {
        signal: AbortSignal.timeout(8000),
        headers: { "User-Agent": "books-web enrichment" },
      }),
    now: () => Date.now(),
    wait: (milliseconds) => delay(milliseconds),
    write: (path, text) => Bun.write(path, text),
  });
}
