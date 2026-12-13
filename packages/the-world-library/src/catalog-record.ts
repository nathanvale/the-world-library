import type { JsonValue } from "agent-cli-kernel";

type CatalogRecordIdentifiers = {
  readonly isbn10: readonly string[];
  readonly isbn13: readonly string[];
  readonly doi: readonly string[];
  readonly openLibrary: readonly string[];
  readonly goodreads: readonly string[];
};

export type CatalogRecord = {
  readonly id: string;
  readonly md5: string | null;
  readonly title: string;
  readonly author: string;
  readonly publisher: string;
  readonly edition: string;
  readonly year: string | null;
  readonly languages: readonly string[];
  readonly extension: string | null;
  readonly filesizeBytes: number | null;
  readonly contentType: string | null;
  readonly description: string;
  readonly identifiers: CatalogRecordIdentifiers;
  readonly libraryHoldings: number;
  readonly score: number | null;
};

export function readRecordKey(target: object, key: string): unknown {
  return Object.hasOwn(target, key) ? Reflect.get(target, key) : undefined;
}

export function parseRecord(value: unknown): object | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : undefined;
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNullableString(value: unknown): string | null {
  const text = asString(value);
  return text === "" ? null : text;
}

function asStringList(value: unknown): string[] {
  const out: string[] = [];
  for (const entry of asArray(value)) {
    const text = asString(entry);
    if (text !== "" && !out.includes(text)) out.push(text);
  }
  return out;
}

function asNonNegativeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function fieldString(record: object | undefined, key: string): string {
  return record === undefined ? "" : asString(readRecordKey(record, key));
}

function fieldNullableString(
  record: object | undefined,
  key: string,
): string | null {
  return record === undefined
    ? null
    : asNullableString(readRecordKey(record, key));
}

function fieldStringList(record: object | undefined, key: string): string[] {
  return record === undefined ? [] : asStringList(readRecordKey(record, key));
}

function extractMd5(
  id: string,
  identifiers: object | undefined,
): string | null {
  const first = fieldStringList(identifiers, "md5")[0];
  if (first !== undefined) return first.toLowerCase();
  if (!id.startsWith("md5:")) return null;
  const rest = id.slice(4).trim().toLowerCase();
  return rest === "" ? null : rest;
}

function extractIdentifiers(
  identifiers: object | undefined,
): CatalogRecordIdentifiers {
  return {
    isbn10: fieldStringList(identifiers, "isbn10"),
    isbn13: fieldStringList(identifiers, "isbn13"),
    doi: fieldStringList(identifiers, "doi"),
    openLibrary: fieldStringList(identifiers, "ol"),
    goodreads: fieldStringList(identifiers, "goodreads"),
  };
}

function mostHoldings(classifications: object | undefined): number {
  let most = 0;
  for (const entry of fieldStringList(classifications, "oclc_holdings")) {
    const count = /^\d+$/.test(entry) ? Number.parseInt(entry, 10) : 0;
    if (count > most) most = count;
  }
  return most;
}

function parseHitScore(hit: object): number | null {
  const rawScore = readRecordKey(hit, "_score");
  return typeof rawScore === "number" && Number.isFinite(rawScore)
    ? Math.round(rawScore * 1000) / 1000
    : null;
}

function mapCatalogHit(rawHit: unknown): CatalogRecord | undefined {
  const hit = parseRecord(rawHit);
  if (hit === undefined) return undefined;
  const source = parseRecord(readRecordKey(hit, "_source"));
  const id =
    fieldNullableString(hit, "_id") ?? fieldNullableString(source, "id");
  if (id === null) return undefined;
  const unified =
    source === undefined
      ? undefined
      : parseRecord(readRecordKey(source, "file_unified_data"));
  const identifiers =
    unified === undefined
      ? undefined
      : parseRecord(readRecordKey(unified, "identifiers_unified"));
  return {
    id,
    md5: extractMd5(id, identifiers),
    title: fieldString(unified, "title_best"),
    author: fieldString(unified, "author_best"),
    publisher: fieldString(unified, "publisher_best"),
    edition: fieldString(unified, "edition_varia_best"),
    year: fieldNullableString(unified, "year_best"),
    languages: fieldStringList(unified, "language_codes"),
    extension: fieldNullableString(unified, "extension_best"),
    filesizeBytes:
      unified === undefined
        ? null
        : asNonNegativeInt(readRecordKey(unified, "filesize_best")),
    contentType: fieldNullableString(unified, "content_type_best"),
    description: fieldString(unified, "stripped_description_best"),
    identifiers: extractIdentifiers(identifiers),
    libraryHoldings: mostHoldings(
      unified === undefined
        ? undefined
        : parseRecord(readRecordKey(unified, "classifications_unified")),
    ),
    score: parseHitScore(hit),
  };
}

export const catalogSearchResultNames: readonly string[] = [
  "id",
  "file_unified_data.title_best",
  "file_unified_data.author_best",
  "file_unified_data.year_best",
  "file_unified_data.language_codes",
  "file_unified_data.extension_best",
  "file_unified_data.filesize_best",
  "file_unified_data.content_type_best",
  "file_unified_data.identifiers_unified.md5",
  "file_unified_data.publisher_best",
  "file_unified_data.identifiers_unified.goodreads",
  "file_unified_data.classifications_unified.oclc_holdings",
];

export function catalogSearchResult(record: CatalogRecord): JsonValue {
  return {
    id: record.id,
    md5: record.md5,
    title: record.title,
    author: record.author,
    year: record.year,
    languages: [...record.languages],
    extension: record.extension,
    filesize_bytes: record.filesizeBytes,
    content_type: record.contentType,
    score: record.score,
  };
}

export function catalogRecordResult(record: CatalogRecord): JsonValue {
  return {
    id: record.id,
    md5: record.md5,
    title: record.title,
    author: record.author,
    publisher: record.publisher,
    edition: record.edition,
    year: record.year,
    languages: [...record.languages],
    extension: record.extension,
    filesize_bytes: record.filesizeBytes,
    content_type: record.contentType,
    description: record.description,
    identifiers: {
      isbn10: [...record.identifiers.isbn10],
      isbn13: [...record.identifiers.isbn13],
      doi: [...record.identifiers.doi],
      open_library: [...record.identifiers.openLibrary],
    },
    score: record.score,
  };
}

type SearchTotalRelation = "eq" | "gte";

function parseSearchTotal(totalRaw: unknown): {
  readonly total: number;
  readonly totalRelation: SearchTotalRelation;
} {
  const totalObj = parseRecord(totalRaw);
  const totalVal =
    typeof totalRaw === "number"
      ? totalRaw
      : totalObj === undefined
        ? undefined
        : readRecordKey(totalObj, "value");
  const total =
    typeof totalVal === "number" &&
    Number.isSafeInteger(totalVal) &&
    totalVal >= 0
      ? totalVal
      : 0;
  const totalRelation: SearchTotalRelation =
    totalObj !== undefined && readRecordKey(totalObj, "relation") === "gte"
      ? "gte"
      : "eq";
  return { total, totalRelation };
}

export function parseSearchResult(body: unknown): {
  readonly total: number;
  readonly totalRelation: SearchTotalRelation;
  readonly tookMs: number;
  readonly records: CatalogRecord[];
} {
  const root = parseRecord(body);
  const hitsRecord =
    root === undefined ? undefined : parseRecord(readRecordKey(root, "hits"));
  const records: CatalogRecord[] = [];
  for (const rawHit of hitsRecord === undefined
    ? []
    : asArray(readRecordKey(hitsRecord, "hits"))) {
    const mapped = mapCatalogHit(rawHit);
    if (mapped !== undefined) records.push(mapped);
  }
  const rawTook = root === undefined ? undefined : readRecordKey(root, "took");
  const tookMs =
    typeof rawTook === "number" && Number.isFinite(rawTook) && rawTook >= 0
      ? rawTook
      : 0;
  const { total, totalRelation } = parseSearchTotal(
    hitsRecord === undefined ? undefined : readRecordKey(hitsRecord, "total"),
  );
  return { total, totalRelation, tookMs, records };
}

export async function readLimitBytes(options: {
  readonly headers: Headers;
  readonly body: ReadableStream<Uint8Array> | null;
  readonly maxBytes: number;
  readonly label: string;
}): Promise<
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly message: string }
> {
  const declared = options.headers.get("content-length");
  if (
    declared !== null &&
    /^\d+$/.test(declared.trim()) &&
    Number.parseInt(declared.trim(), 10) > options.maxBytes
  ) {
    await options.body?.cancel();
    return {
      ok: false,
      message: `${options.label} exceeded ${String(options.maxBytes)} bytes.`,
    };
  }
  if (options.body === null) {
    return { ok: true, bytes: new Uint8Array(0) };
  }
  const reader = options.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const next: { readonly done: boolean; readonly value?: unknown } =
        await reader.read();
      if (next.done) break;
      const chunk = next.value;
      if (!(chunk instanceof Uint8Array)) continue;
      total += chunk.byteLength;
      if (total > options.maxBytes) {
        await reader.cancel();
        return {
          ok: false,
          message: `${options.label} exceeded ${String(options.maxBytes)} bytes.`,
        };
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}
