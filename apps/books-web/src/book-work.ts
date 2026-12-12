import type { BookCard } from "./book-card";

export type BookWork = {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly editions: readonly BookCard[];
};

const asides = /\[[^\]]*\]|\([^)]*\)/g;

function calm(text: string): string {
  const shouting = text === text.toUpperCase() && /[A-Z]/.test(text);
  if (!shouting) return text;
  return text
    .toLowerCase()
    .replace(/(^|[\s\-'])([a-z])/g, (_, gap: string, letter: string) => {
      return `${gap}${letter.toUpperCase()}`;
    });
}

function tidy(text: string): string {
  return calm(text.replace(asides, " ").replace(/\s+/g, " ").trim());
}

function firstNameFirst(name: string): string {
  const parts = name.split(",").map((part) => part.trim());
  const [last, first] = parts;
  if (parts.length !== 2 || !last || !first) return name.trim();
  return `${first} ${last}`;
}

export function readerName(author: string): string {
  return author
    .replace(asides, " ")
    .split(";")
    .map((name) => calm(firstNameFirst(name).replace(/\s+/g, " ").trim()))
    .filter((name) => name.length > 0)
    .join(", ");
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 0);
}

function titleKey(title: string): string {
  return words(tidy(title)).join(" ").replace(/^the /, "");
}

function nameKey(author: string): string {
  return words(readerName(author)).sort().join(" ");
}

type Placed = { readonly book: BookCard; readonly key: string };

function placed(books: readonly BookCard[]): Placed[] {
  const count = new Map<string, number>();
  const own = books.map(
    (book) => `${titleKey(book.title)}|${nameKey(book.author)}`,
  );
  for (const key of own) count.set(key, (count.get(key) ?? 0) + 1);
  return books.map((book, index) => {
    const key = own[index] ?? "";
    const swapped = `${titleKey(book.author)}|${nameKey(book.title)}`;
    if ((count.get(swapped) ?? 0) <= (count.get(key) ?? 0)) {
      return { book, key };
    }
    return {
      book: { ...book, title: book.author, author: book.title },
      key: swapped,
    };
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

export function bookWorks(books: readonly BookCard[]): BookWork[] {
  const groups = new Map<string, BookCard[]>();
  for (const { book, key } of placed(books)) {
    groups.set(key, [...(groups.get(key) ?? []), book]);
  }
  return [...groups].map(([id, group]) => ({
    id,
    title: mostWritten(group.map((book) => tidy(book.title))),
    author: mostWritten(group.map((book) => readerName(book.author))),
    editions: group.toSorted(byRank),
  }));
}

const mostCoverEditions = 4;

export function coverRoute(work: BookWork): string | null {
  const [first, ...rest] = work.editions
    .flatMap((edition) => (edition.md5 === null ? [] : [edition.md5]))
    .slice(0, mostCoverEditions);
  if (first === undefined) return null;
  return rest.length === 0
    ? `/covers/${first}`
    : `/covers/${first}?also=${rest.join(",")}`;
}

export const coverTintCount = 8;

export function coverTint(work: BookWork): number {
  let sum = 0;
  for (const letter of work.id) {
    sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  }
  return sum % coverTintCount;
}
