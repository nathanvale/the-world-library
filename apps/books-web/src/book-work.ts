import type { BookCard } from "./book-card";
import { shownWords } from "./book-title";

export type BookWork = {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly book: BookCard | null;
  readonly editions: readonly BookCard[];
};

const asides = /\[[^\]]*\]|\([^)]*\)/g;
const creditRoles =
  /^(?:author|editor|eds?\.?|translator|illustrator|compiler|contributor)$/i;
const lifeDates = /^\d{3,4}\??\s*-?\s*(\d{3,4})?\??\.?$/;
const edgeMarks = /^[\s.,:;/-]+|[\s.,:;/-]+$/g;

function calm(text: string): string {
  const shouting = text === text.toUpperCase() && /[A-Z]/.test(text);
  if (!shouting) return text;
  return text
    .toLowerCase()
    .replace(/(^|[\s\-'])([a-z])/g, (_, gap: string, letter: string) => {
      return `${gap}${letter.toUpperCase()}`;
    });
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 0);
}

function sameWords(text: string): string {
  return words(text).sort().join(" ");
}

function nameParts(segment: string): string[] {
  return segment
    .split(",")
    .map((part) => part.replace(/^\s*by\s+/i, "").trim())
    .filter((part) => part.length > 0 && !lifeDates.test(part));
}

function namesIn(segment: string): string[] {
  const parts = nameParts(segment);
  const names: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    const next = parts[index + 1];
    if (!part.includes(" ") && next !== undefined) {
      names.push(`${next} ${part}`);
      index += 1;
    } else {
      names.push(part);
    }
  }
  return names;
}

const mostRemembered = 4000;

function rememberedBy<T>(read: (text: string) => T): (text: string) => T {
  const seen = new Map<string, T>();
  return (text) => {
    const known = seen.get(text);
    if (known !== undefined) return known;
    if (seen.size >= mostRemembered) seen.clear();
    const fresh = read(text);
    seen.set(text, fresh);
    return fresh;
  };
}

const readerNames = rememberedBy(function readerNames(
  author: string,
): string[] {
  const seen = new Set<string>();
  return author
    .replace(asides, " ")
    .split(";")
    .flatMap(namesIn)
    .map((name) => calm(name.replace(/\s+/g, " ").trim()))
    .filter((name) => !creditRoles.test(name))
    .filter((name) => {
      const key = sameWords(name);
      if (key.length === 0 || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
});

export const readerName = rememberedBy((author: string): string =>
  readerNames(author).join(", "),
);

const nameKey = rememberedBy(function nameKey(author: string): string {
  const all = words(readerNames(author)[0] ?? "").sort();
  const full = all.filter((word) => word.length > 1);
  return (full.length > 0 ? full : all).join(" ");
});

function withoutName(title: string, name: string): string {
  const all = title.split(" ");
  const size = name.split(" ").length;
  if (name.length === 0 || all.length <= size) return title;
  if (sameWords(all.slice(-size).join(" ")) === name) {
    return all.slice(0, -size).join(" ").replace(edgeMarks, "");
  }
  if (sameWords(all.slice(0, size).join(" ")) === name) {
    return all.slice(size).join(" ").replace(edgeMarks, "");
  }
  return title;
}

const shownTitleWords = rememberedBy((title: string) =>
  shownWords(
    title
      .replace(asides, " ")
      .replace(/\s+([:;,.])/g, "$1")
      .replace(/\s+/g, " ")
      .trim(),
  ),
);

function readerTitle(book: BookCard): string {
  const title = shownTitleWords(book.title);
  return withoutName(title, nameKey(book.author)) || title;
}

export function titleKey(title: string): string {
  return words(title)
    .join(" ")
    .replace(/^the /, "")
    .replace(/ a novel$/, "");
}

function workKey(book: BookCard): string {
  return `${titleKey(readerTitle(book))}|${nameKey(book.author)}`;
}

function turned(book: BookCard): BookCard {
  return { ...book, title: book.author, author: book.title };
}

type Placed = { readonly book: BookCard; readonly key: string };

function tally(keys: readonly string[]): Map<string, number> {
  const count = new Map<string, number>();
  for (const key of keys) count.set(key, (count.get(key) ?? 0) + 1);
  return count;
}

function placed(books: readonly BookCard[]): Placed[] {
  const own = books.map(workKey);
  const works = tally(own);
  const writers = tally(books.map((book) => nameKey(book.author)));
  const seen = (count: Map<string, number>, key: string) => count.get(key) ?? 0;
  return books.map((book, index) => {
    const key = own[index] ?? "";
    const swapped = workKey(turned(book));
    const likelier = seen(works, swapped) > seen(works, key);
    const misfiled =
      seen(writers, nameKey(book.title)) > 1 &&
      seen(writers, nameKey(book.author)) < 2;
    return likelier || misfiled
      ? { book: turned(book), key: swapped }
      : { book, key };
  });
}

const formatRank: Readonly<Record<string, number>> = { epub: 0, pdf: 1 };

function rank(book: BookCard): readonly number[] {
  return [
    book.md5 === null ? 1 : 0,
    formatRank[book.format?.toLowerCase() ?? ""] ?? 2,
    -(Number.parseInt(book.year ?? "", 10) || 0),
    -(book.sizeBytes ?? 0),
  ];
}

function byRank(a: BookCard, b: BookCard): number {
  const left = rank(a);
  const right = rank(b);
  for (const [index, value] of left.entries()) {
    const gap = value - (right[index] ?? 0);
    if (gap !== 0) return gap;
  }
  return 0;
}

function mostWritten(values: readonly string[]): string {
  const count = new Map<string, number>();
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1);
  let best = values[0] ?? "";
  for (const [value, seen] of count) {
    if (seen > (count.get(best) ?? 0)) best = value;
  }
  return best;
}

function workOf(id: string, group: readonly BookCard[]): BookWork {
  const title = mostWritten(group.map(readerTitle));
  const author = mostWritten(group.map((book) => readerName(book.author)));
  const editions = group
    .toSorted(byRank)
    .map((edition) => ({ ...edition, title, author }));
  return { id, title, author, book: editions[0] ?? null, editions };
}

export function bookWorks(books: readonly BookCard[]): BookWork[] {
  const groups = new Map<string, BookCard[]>();
  for (const { book, key } of placed(books)) {
    groups.set(key, [...(groups.get(key) ?? []), book]);
  }
  return [...groups]
    .map(([id, group]) => workOf(id, group))
    .sort((a, b) => b.editions.length - a.editions.length);
}

const mostCoverEditions = 4;
const coverLook = "2";

export function coverRoute(work: BookWork): string | null {
  const [first, ...rest] = work.editions
    .flatMap((edition) => (edition.md5 === null ? [] : [edition.md5]))
    .slice(0, mostCoverEditions);
  if (first === undefined) return null;
  const query = new URLSearchParams({ title: work.title, author: work.author });
  if (rest.length > 0) query.set("also", rest.join(","));
  query.set("look", coverLook);
  return `/covers/${first}?${query.toString()}`;
}

export const coverTintCount = 8;

export function coverTint(work: BookWork): number {
  let sum = 0;
  for (const letter of work.id) {
    sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  }
  return sum % coverTintCount;
}
