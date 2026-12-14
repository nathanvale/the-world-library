import type { BookCard } from "./book-card";
import { bookWorks } from "./book-work";

export type BookFilter = {
  readonly formats: readonly string[];
  readonly languages: readonly string[];
};

type FilterKind = "format" | "language";

export type FilterChip = {
  readonly kind: FilterKind;
  readonly value: string;
  readonly label: string;
  readonly count: number;
  readonly on: boolean;
  readonly disabled: boolean;
};

const householdFormats = ["epub", "pdf"];
const householdLanguages = ["en"];
const mostLanguages = 5;

function formatOf(book: BookCard): string {
  return book.format?.toLowerCase() ?? "other";
}

function languagesOf(book: BookCard): string[] {
  return [
    ...new Set(
      book.languages.map((code) => code.toLowerCase().split("-")[0] ?? ""),
    ),
  ].filter((code) => code.length > 0);
}

function speaks(book: BookCard, languages: readonly string[]): boolean {
  const own = languagesOf(book);
  return own.length === 0 || own.some((code) => languages.includes(code));
}

export function filterBooks(
  books: readonly BookCard[],
  filter: BookFilter,
): BookCard[] {
  return books.filter(
    (book) =>
      filter.formats.includes(formatOf(book)) && speaks(book, filter.languages),
  );
}

function ordered(
  values: readonly string[],
  household: readonly string[],
): string[] {
  const count = new Map<string, number>();
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1);
  const rank = (value: string) => (household.includes(value) ? 0 : 1);
  return [...count.keys()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (count.get(b) ?? 0) - (count.get(a) ?? 0) ||
      a.localeCompare(b),
  );
}

function formatsIn(books: readonly BookCard[]): string[] {
  return ordered(books.map(formatOf), householdFormats);
}

function languagesIn(books: readonly BookCard[]): string[] {
  return ordered(books.flatMap(languagesOf), householdLanguages).slice(
    0,
    mostLanguages,
  );
}

function known(household: readonly string[], present: readonly string[]) {
  return household.filter((value) => present.includes(value));
}

export function startFilter(books: readonly BookCard[]): BookFilter {
  const formats = formatsIn(books);
  const languages = languagesIn(books);
  const ownFormats = known(householdFormats, formats);
  const ownLanguages = known(householdLanguages, languages);
  const tries: BookFilter[] = [
    { formats: ownFormats, languages: ownLanguages },
    { formats, languages: ownLanguages },
    { formats: ownFormats, languages },
  ];
  return (
    tries.find((each) => filterBooks(books, each).length > 0) ?? {
      formats,
      languages,
    }
  );
}

function toggled(values: readonly string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((each) => each !== value)
    : [...values, value];
}

export function toggledFilter(
  filter: BookFilter,
  kind: FilterKind,
  value: string,
): BookFilter {
  return kind === "format"
    ? { ...filter, formats: toggled(filter.formats, value) }
    : { ...filter, languages: toggled(filter.languages, value) };
}

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const namedLanguages = new Map<string, string>();

function freshLanguageName(code: string): string {
  try {
    const name = languageNames.of(code);
    return name === undefined || name === code ? code.toUpperCase() : name;
  } catch {
    return code.toUpperCase();
  }
}

function languageName(code: string): string {
  const known = namedLanguages.get(code);
  if (known !== undefined) return known;
  const name = freshLanguageName(code);
  namedLanguages.set(code, name);
  return name;
}

function labelOf(kind: FilterKind, value: string): string {
  return kind === "format" ? value.toUpperCase() : languageName(value);
}

function holds(book: BookCard, kind: FilterKind, value: string): boolean {
  return kind === "format"
    ? formatOf(book) === value
    : languagesOf(book).includes(value);
}

function chipOf(
  books: readonly BookCard[],
  filter: BookFilter,
  kind: FilterKind,
  value: string,
): FilterChip {
  const on = (kind === "format" ? filter.formats : filter.languages).includes(
    value,
  );
  const others: BookFilter =
    kind === "format"
      ? { formats: formatsIn(books), languages: filter.languages }
      : { formats: filter.formats, languages: languagesIn(books) };
  const count = bookWorks(
    filterBooks(books, others).filter((book) => holds(book, kind, value)),
  ).length;
  const after = filterBooks(books, toggledFilter(filter, kind, value));
  return {
    kind,
    value,
    label: labelOf(kind, value),
    count,
    on,
    disabled: on ? after.length === 0 : count === 0,
  };
}

export function filterChips(
  books: readonly BookCard[],
  filter: BookFilter,
): FilterChip[] {
  return [
    ...formatsIn(books).map((value) => chipOf(books, filter, "format", value)),
    ...languagesIn(books).map((value) =>
      chipOf(books, filter, "language", value),
    ),
  ];
}

function either(labels: readonly string[]): string {
  const last = labels.at(-1) ?? "";
  return labels.length < 2
    ? last
    : `${labels.slice(0, -1).join(", ")} or ${last}`;
}

export function filterAnnouncement(count: number, filter: BookFilter): string {
  const formats = either(filter.formats.map((each) => labelOf("format", each)));
  const noun = count === 1 ? "book" : "books";
  const languages = either(
    filter.languages.map((each) => labelOf("language", each)),
  );
  const shown = `${String(count)} ${formats} ${noun}`.replace(/\s+/g, " ");
  return languages.length === 0 ? `${shown}.` : `${shown} in ${languages}.`;
}
