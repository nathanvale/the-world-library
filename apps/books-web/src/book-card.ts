import { shownTitle, titleLine } from "./book-title";

export type BookCard = {
  readonly id: string;
  readonly md5: string | null;
  readonly title: string;
  readonly author: string;
  readonly year: string | null;
  readonly format: string | null;
  readonly sizeBytes: number | null;
  readonly languages: readonly string[];
};

export type BookSearch = {
  readonly query: string;
  readonly total: number;
  readonly books: readonly BookCard[];
};

export type BookFileLink = {
  readonly md5: string;
  readonly fileUrl: string;
  readonly sizeBytes: number;
};

type UnknownRecord = Readonly<Record<string, unknown>>;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function catalogRecord(reply: unknown): UnknownRecord {
  if (!isRecord(reply)) return {};
  return isRecord(reply.record) ? reply.record : reply;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function wholeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function parseBookCard(entry: unknown): BookCard | null {
  if (!isRecord(entry)) return null;
  const id = text(entry.id);
  if (id === null) return null;
  return {
    id,
    md5: text(entry.md5),
    title: text(entry.title) ?? "Untitled",
    author: text(entry.author) ?? "Unknown author",
    year: text(entry.year),
    format: text(entry.extension),
    sizeBytes: wholeNumber(entry.filesize_bytes),
    languages: Array.isArray(entry.languages)
      ? entry.languages.filter((code) => typeof code === "string")
      : [],
  };
}

export function isBookMd5(text: string): boolean {
  return /^[0-9a-f]{32}$/.test(text);
}

export function parseBookRecord(reply: unknown): BookCard | null {
  return parseBookCard(catalogRecord(reply));
}

export function parseBookSearch(content: unknown): BookSearch {
  if (!isRecord(content) || !Array.isArray(content.results)) {
    throw new Error("search_catalog returned no results list");
  }
  return {
    query: text(content.query) ?? "",
    total: wholeNumber(content.total) ?? 0,
    books: content.results.flatMap((entry) => {
      const card = parseBookCard(entry);
      return card === null ? [] : [card];
    }),
  };
}

export function parseBookFileLink(content: unknown): BookFileLink {
  const md5 = isRecord(content) ? text(content.md5) : null;
  const fileUrl = isRecord(content) ? text(content.file_url) : null;
  const sizeBytes = isRecord(content) ? wholeNumber(content.bytes) : null;
  if (md5 === null || fileUrl === null || sizeBytes === null) {
    throw new Error("download_library_file returned no signed file link");
  }
  return { md5, fileUrl, sizeBytes };
}

const sizeUnits = ["B", "KB", "MB", "GB"] as const;

export function readableSize(sizeBytes: number | null): string {
  if (sizeBytes === null) return "size unknown";
  let size = sizeBytes;
  let unit = 0;
  while (size >= 1024 && unit < sizeUnits.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? String(size) : size.toFixed(1);
  return `${rounded} ${sizeUnits[unit] ?? "B"}`;
}

export function downloadFileName(book: BookCard): string {
  const stem = titleLine(shownTitle(book.title))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const format = book.format ?? "bin";
  return `books-web-${stem || "book"}-${(book.md5 ?? book.id).slice(0, 8)}.${format}`;
}

export function bookFileRoute(book: BookCard, as: "read" | "save"): string {
  const name = encodeURIComponent(downloadFileName(book));
  return `/books/${book.md5 ?? ""}?name=${name}&as=${as}`;
}

export function fileLinkRoute(link: BookFileLink): string {
  const served = decodeURIComponent(
    new URL(link.fileUrl).pathname.split("/").at(-1) ?? "",
  );
  const format =
    /\.([a-z0-9]{2,5})$/i.exec(served)?.[1]?.toLowerCase() ?? "bin";
  const stem = served
    .slice(0, served.length - format.length - 1)
    .toLowerCase()
    .replace(/^books-web-/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const name = `books-web-${stem || link.md5.slice(0, 8)}.${format}`;
  const signed = encodeURIComponent(link.fileUrl);
  return `/books/${link.md5}?name=${encodeURIComponent(name)}&as=save&signed=${signed}`;
}

export function isReadableBook(book: BookCard): boolean {
  return book.md5 !== null && book.format === "pdf";
}

export function isDownloadBook(book: BookCard): boolean {
  return book.md5 !== null && book.format === "epub";
}
