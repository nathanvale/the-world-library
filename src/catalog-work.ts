import { parseRecordDigest } from "./fast-download.ts";

export const catalogSources = [
  "internet-archive",
  "open-library",
  "gutendex",
  "crossref",
  "openalex",
] as const;

export type CatalogSource = (typeof catalogSources)[number];

const archiveIdentifierTag: unique symbol = Symbol("ArchiveIdentifier");

export type ArchiveIdentifier = {
  readonly [archiveIdentifierTag]: true;
  readonly value: string;
};

export type CatalogManifestation = {
  readonly md5: string;
  readonly format: string;
  readonly fileName: string;
  readonly sizeBytes: number | null;
  readonly source: "internet-archive";
  readonly archiveId: string;
};

export type CatalogSourceRecord = {
  readonly source: CatalogSource;
  readonly rank: number;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly isbns: readonly string[];
  readonly doi: string | null;
  readonly archiveIds: readonly ArchiveIdentifier[];
  readonly openLibraryKey: string | null;
  readonly urls: readonly string[];
};

export type CatalogWork = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly sources: readonly CatalogSource[];
  readonly identifiers: {
    readonly isbn: readonly string[];
    readonly doi: string | null;
    readonly ia: readonly string[];
    readonly openLibrary: string | null;
  };
  readonly manifestations: readonly CatalogManifestation[];
  readonly urls: readonly string[];
  readonly rrfScore: number;
};

const ARCHIVE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const BOOK_EXTENSIONS = new Map<string, string>([
  [".pdf", "pdf"],
  [".epub", "epub"],
  [".djvu", "djvu"],
  [".mobi", "mobi"],
  [".azw3", "azw3"],
  [".fb2", "fb2"],
  [".txt", "txt"],
  [".rtf", "rtf"],
  [".cbz", "cbz"],
  [".cbr", "cbr"],
]);

export function parseArchiveIdentifier(
  raw: string,
):
  | { readonly ok: true; readonly value: ArchiveIdentifier }
  | { readonly ok: false; readonly message: string } {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("..") ||
    !ARCHIVE_ID_PATTERN.test(trimmed)
  ) {
    return { ok: false, message: "Invalid archive identifier." };
  }
  return {
    ok: true,
    value: { [archiveIdentifierTag]: true, value: trimmed },
  };
}

function ownField(target: object, key: string): unknown {
  return Object.hasOwn(target, key) ? Reflect.get(target, key) : undefined;
}

function asRecord(value: unknown): object | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : undefined;
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function stringList(value: unknown): string[] {
  if (typeof value === "string") {
    const single = nonEmptyString(value);
    return single === undefined ? [] : [single];
  }
  const out: string[] = [];
  for (const entry of asArray(value)) {
    const text = nonEmptyString(entry);
    if (text !== undefined && !out.includes(text)) out.push(text);
  }
  return out;
}

function parseYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === "string") {
    const match = /\b(\d{4})\b/.exec(value);
    if (match?.[1] !== undefined) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

function extractIsbns(value: unknown): string[] {
  const out: string[] = [];
  for (const raw of stringList(value)) {
    const cleaned = raw.replace(/[^0-9Xx]/g, "").toUpperCase();
    if (
      (cleaned.length === 10 || cleaned.length === 13) &&
      !out.includes(cleaned)
    ) {
      out.push(cleaned);
    }
  }
  return out;
}

function normalizeDoi(value: unknown): string | null {
  const raw = nonEmptyString(value);
  if (raw === undefined) return null;
  const stripped = raw
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .trim()
    .toLowerCase();
  return stripped === "" ? null : stripped;
}

function extractArchiveIds(value: unknown): ArchiveIdentifier[] {
  const out: ArchiveIdentifier[] = [];
  const seen = new Set<string>();
  for (const raw of stringList(value)) {
    const parsed = parseArchiveIdentifier(raw);
    if (parsed.ok && !seen.has(parsed.value.value)) {
      seen.add(parsed.value.value);
      out.push(parsed.value);
    }
  }
  return out;
}

function extractDocs(
  body: unknown,
  path: readonly string[],
): readonly unknown[] {
  let current: unknown = body;
  for (const key of path) {
    const record = asRecord(current);
    if (record === undefined) return [];
    current = ownField(record, key);
  }
  return asArray(current);
}

function parseArchiveDocs(body: unknown): CatalogSourceRecord[] {
  const out: CatalogSourceRecord[] = [];
  for (const rawDoc of extractDocs(body, ["response", "docs"])) {
    const doc = asRecord(rawDoc);
    if (doc === undefined) continue;
    const title = nonEmptyString(ownField(doc, "title"));
    const idRaw = nonEmptyString(ownField(doc, "identifier"));
    if (title === undefined || idRaw === undefined) continue;
    const parsedId = parseArchiveIdentifier(idRaw);
    out.push({
      source: "internet-archive",
      rank: out.length + 1,
      title,
      authors: stringList(ownField(doc, "creator")),
      year: parseYear(ownField(doc, "year")),
      isbns: extractIsbns(ownField(doc, "isbn")),
      doi: null,
      archiveIds: parsedId.ok ? [parsedId.value] : [],
      openLibraryKey: null,
      urls: parsedId.ok
        ? [`https://archive.org/details/${parsedId.value.value}`]
        : [],
    });
  }
  return out;
}

function parseOpenLibraryDocs(body: unknown): CatalogSourceRecord[] {
  const out: CatalogSourceRecord[] = [];
  for (const rawDoc of extractDocs(body, ["docs"])) {
    const doc = asRecord(rawDoc);
    if (doc === undefined) continue;
    const title = nonEmptyString(ownField(doc, "title"));
    if (title === undefined) continue;
    const key = nonEmptyString(ownField(doc, "key")) ?? null;
    out.push({
      source: "open-library",
      rank: out.length + 1,
      title,
      authors: stringList(ownField(doc, "author_name")),
      year: parseYear(ownField(doc, "first_publish_year")),
      isbns: extractIsbns(ownField(doc, "isbn")),
      doi: null,
      archiveIds: extractArchiveIds(ownField(doc, "ia")),
      openLibraryKey: key,
      urls: key === null ? [] : [`https://openlibrary.org${key}`],
    });
  }
  return out;
}

function parseNamedAuthors(value: unknown, key: string): string[] {
  const authors: string[] = [];
  for (const rawEntry of asArray(value)) {
    const entry = asRecord(rawEntry);
    const name =
      entry === undefined ? undefined : nonEmptyString(ownField(entry, key));
    if (name !== undefined) authors.push(name);
  }
  return authors;
}

function parseGutendexItem(
  rawItem: unknown,
  rank: number,
): CatalogSourceRecord | undefined {
  const item = asRecord(rawItem);
  if (item === undefined) return undefined;
  const title = nonEmptyString(ownField(item, "title"));
  if (title === undefined) return undefined;
  const id = ownField(item, "id");
  const urls =
    typeof id === "number" && Number.isInteger(id)
      ? [`https://www.gutenberg.org/ebooks/${String(id)}`]
      : [];
  return {
    source: "gutendex",
    rank,
    title,
    authors: parseNamedAuthors(ownField(item, "authors"), "name"),
    year: null,
    isbns: [],
    doi: null,
    archiveIds: [],
    openLibraryKey: null,
    urls,
  };
}

function parseGutendexDocs(
  body: unknown,
  limit: number,
): CatalogSourceRecord[] {
  const out: CatalogSourceRecord[] = [];
  for (const rawItem of extractDocs(body, ["results"]).slice(0, limit)) {
    const record = parseGutendexItem(rawItem, out.length + 1);
    if (record !== undefined) out.push(record);
  }
  return out;
}

function parseCrossrefAuthors(value: unknown): string[] {
  const authors: string[] = [];
  for (const rawAuthor of asArray(value)) {
    const author = asRecord(rawAuthor);
    if (author === undefined) continue;
    const full = nonEmptyString(ownField(author, "name"));
    if (full !== undefined) {
      authors.push(full);
      continue;
    }
    const parts = [
      nonEmptyString(ownField(author, "given")),
      nonEmptyString(ownField(author, "family")),
    ].filter((part) => part !== undefined);
    if (parts.length > 0) authors.push(parts.join(" "));
  }
  return authors;
}

function parseCrossrefDocs(body: unknown): CatalogSourceRecord[] {
  const root = asRecord(body);
  const message =
    root === undefined ? undefined : asRecord(ownField(root, "message"));
  const items =
    message === undefined ? [] : asArray(ownField(message, "items"));
  const out: CatalogSourceRecord[] = [];
  for (const rawItem of items) {
    const item = asRecord(rawItem);
    if (item === undefined) continue;
    const title = stringList(ownField(item, "title"))[0];
    if (title === undefined) continue;
    const doi = normalizeDoi(ownField(item, "DOI"));
    const issued = asRecord(ownField(item, "issued"));
    const parts =
      issued === undefined ? [] : asArray(ownField(issued, "date-parts"));
    const url = nonEmptyString(ownField(item, "URL"));
    const urls =
      url !== undefined
        ? [url]
        : doi !== null
          ? [`https://doi.org/${doi}`]
          : [];
    out.push({
      source: "crossref",
      rank: out.length + 1,
      title,
      authors: parseCrossrefAuthors(ownField(item, "author")),
      year: parseYear(asArray(parts[0])[0]),
      isbns: extractIsbns(ownField(item, "ISBN")),
      doi,
      archiveIds: [],
      openLibraryKey: null,
      urls,
    });
  }
  return out;
}

function parseOpenAlexAuthors(value: unknown): string[] {
  const authors: string[] = [];
  for (const rawAuthorship of asArray(value)) {
    const authorship = asRecord(rawAuthorship);
    const author =
      authorship === undefined
        ? undefined
        : asRecord(ownField(authorship, "author"));
    const name =
      author === undefined
        ? undefined
        : nonEmptyString(ownField(author, "display_name"));
    if (name !== undefined) authors.push(name);
  }
  return authors;
}

function openAlexUrls(item: object, doi: string | null): string[] {
  const openAccess = asRecord(ownField(item, "open_access"));
  const oaUrl =
    openAccess === undefined
      ? undefined
      : nonEmptyString(ownField(openAccess, "oa_url"));
  if (oaUrl !== undefined) return [oaUrl];
  if (doi !== null) return [`https://doi.org/${doi}`];
  const idUrl = nonEmptyString(ownField(item, "id"));
  return idUrl === undefined ? [] : [idUrl];
}

function parseOpenAlexItem(
  rawItem: unknown,
  rank: number,
): CatalogSourceRecord | undefined {
  const item = asRecord(rawItem);
  if (item === undefined) return undefined;
  const title = nonEmptyString(ownField(item, "display_name"));
  if (title === undefined) return undefined;
  const doi = normalizeDoi(ownField(item, "doi"));
  return {
    source: "openalex",
    rank,
    title,
    authors: parseOpenAlexAuthors(ownField(item, "authorships")),
    year: parseYear(ownField(item, "publication_year")),
    isbns: [],
    doi,
    archiveIds: [],
    openLibraryKey: null,
    urls: openAlexUrls(item, doi),
  };
}

function parseOpenAlexDocs(body: unknown): CatalogSourceRecord[] {
  const out: CatalogSourceRecord[] = [];
  for (const rawItem of extractDocs(body, ["results"])) {
    const record = parseOpenAlexItem(rawItem, out.length + 1);
    if (record !== undefined) out.push(record);
  }
  return out;
}

const EXCLUDED_ARCHIVE_SUFFIXES = [
  "_encrypted.pdf",
  "_lcp.epub",
  "_lcp.pdf",
  "_djvu.txt",
] as const;

function bookFormatForFileName(fileName: string): string | undefined {
  const lower = fileName.toLowerCase();
  if (EXCLUDED_ARCHIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix))) {
    return undefined;
  }
  for (const [extension, format] of BOOK_EXTENSIONS) {
    if (lower.endsWith(extension)) return format;
  }
  return undefined;
}

function parseFileSize(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

export function parseArchiveManifestations(
  body: unknown,
  archiveId: ArchiveIdentifier,
): CatalogManifestation[] {
  const root = asRecord(body);
  const files = root === undefined ? [] : asArray(ownField(root, "files"));
  const out: CatalogManifestation[] = [];
  const seen = new Set<string>();
  for (const rawFile of files) {
    const file = asRecord(rawFile);
    if (file === undefined) continue;
    const fileName = nonEmptyString(ownField(file, "name"));
    const rawMd5 = nonEmptyString(ownField(file, "md5"));
    if (fileName === undefined || rawMd5 === undefined) continue;
    const format = bookFormatForFileName(fileName);
    if (format === undefined) continue;
    const digest = parseRecordDigest(rawMd5);
    if (!digest.ok || seen.has(digest.value.value)) continue;
    seen.add(digest.value.value);
    out.push({
      md5: digest.value.value,
      format,
      fileName,
      sizeBytes: parseFileSize(ownField(file, "size")),
      source: "internet-archive",
      archiveId: archiveId.value,
    });
  }
  return out;
}

export function parseCatalogSourceRecords(options: {
  readonly source: CatalogSource;
  readonly body: unknown;
  readonly limit: number;
}): CatalogSourceRecord[] {
  switch (options.source) {
    case "internet-archive":
      return parseArchiveDocs(options.body);
    case "open-library":
      return parseOpenLibraryDocs(options.body);
    case "gutendex":
      return parseGutendexDocs(options.body, options.limit);
    case "crossref":
      return parseCrossrefDocs(options.body);
    case "openalex":
      return parseOpenAlexDocs(options.body);
    default: {
      const unhandled: never = options.source;
      return unhandled;
    }
  }
}
