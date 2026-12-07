import type {
  ArchiveIdentifier,
  CatalogManifestation,
  CatalogSource,
  CatalogSourceRecord,
  CatalogWork,
} from "./catalog-work.ts";

const RRF_K = 60;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function linkageKeysFor(candidate: CatalogSourceRecord): string[] {
  const keys: string[] = [];
  if (candidate.doi !== null) keys.push(`doi:${candidate.doi}`);
  for (const isbn of candidate.isbns) keys.push(`isbn:${isbn}`);
  for (const archiveId of candidate.archiveIds) {
    keys.push(`ia:${archiveId.value}`);
  }
  const normTitle = normalizeText(candidate.title);
  const normAuthor =
    candidate.authors[0] === undefined
      ? ""
      : normalizeText(candidate.authors[0]);
  if (normTitle !== "") keys.push(`ta:${normTitle}|${normAuthor}`);
  return keys;
}

type MutableBucket = {
  title: string;
  readonly authors: string[];
  year: number | null;
  readonly sources: CatalogSource[];
  readonly isbns: string[];
  doi: string | null;
  readonly archiveIds: string[];
  openLibraryKey: string | null;
  readonly urls: string[];
  readonly manifestations: CatalogManifestation[];
  readonly seenDigests: Set<string>;
  rrfScore: number;
};

function appendUnique<T>(target: T[], values: readonly T[]): void {
  for (const value of values) {
    if (!target.includes(value)) target.push(value);
  }
}

function mergeCandidate(
  bucket: MutableBucket,
  candidate: CatalogSourceRecord,
  manifestationsByArchive: ReadonlyMap<string, readonly CatalogManifestation[]>,
): void {
  if (bucket.year === null && candidate.year !== null) {
    bucket.year = candidate.year;
  }
  if (bucket.doi === null && candidate.doi !== null) bucket.doi = candidate.doi;
  if (bucket.openLibraryKey === null && candidate.openLibraryKey !== null) {
    bucket.openLibraryKey = candidate.openLibraryKey;
  }
  appendUnique(bucket.authors, candidate.authors);
  appendUnique(bucket.sources, [candidate.source]);
  appendUnique(bucket.isbns, candidate.isbns);
  const rawIds = candidate.archiveIds.map((entry) => entry.value);
  appendUnique(bucket.archiveIds, rawIds);
  appendUnique(bucket.urls, candidate.urls);
  for (const archiveId of rawIds) {
    for (const item of manifestationsByArchive.get(archiveId) ?? []) {
      if (!bucket.seenDigests.has(item.md5)) {
        bucket.seenDigests.add(item.md5);
        bucket.manifestations.push(item);
      }
    }
  }
  bucket.rrfScore += 1 / (RRF_K + candidate.rank);
}

function compareWorks(left: CatalogWork, right: CatalogWork): number {
  if (right.rrfScore !== left.rrfScore) return right.rrfScore - left.rrfScore;
  if (left.title < right.title) return -1;
  if (left.title > right.title) return 1;
  return 0;
}

function findBucketIndex(
  keys: readonly string[],
  keyToBucket: ReadonlyMap<string, number>,
): number | undefined {
  for (const key of keys) {
    const found = keyToBucket.get(key);
    if (found !== undefined) return found;
  }
  return undefined;
}

function createEmptyBucket(candidate: CatalogSourceRecord): MutableBucket {
  return {
    title: candidate.title,
    authors: [],
    year: candidate.year,
    sources: [],
    isbns: [],
    doi: candidate.doi,
    archiveIds: [],
    openLibraryKey: candidate.openLibraryKey,
    urls: [],
    manifestations: [],
    seenDigests: new Set<string>(),
    rrfScore: 0,
  };
}

export function rankCatalogWorks(options: {
  readonly records: readonly CatalogSourceRecord[];
  readonly manifestationsByArchive: ReadonlyMap<
    string,
    readonly CatalogManifestation[]
  >;
}): readonly CatalogWork[] {
  const buckets: MutableBucket[] = [];
  const keyToBucket = new Map<string, number>();

  for (const candidate of options.records) {
    const keys = linkageKeysFor(candidate);
    const existingIndex = findBucketIndex(keys, keyToBucket);
    const targetIndex = existingIndex ?? buckets.length;
    const bucket =
      existingIndex === undefined
        ? createEmptyBucket(candidate)
        : buckets[existingIndex];
    if (bucket !== undefined) {
      mergeCandidate(bucket, candidate, options.manifestationsByArchive);
      if (existingIndex === undefined) buckets.push(bucket);
    }
    for (const key of keys) {
      if (!keyToBucket.has(key)) keyToBucket.set(key, targetIndex);
    }
  }

  return buckets
    .map(
      (bucket): CatalogWork => ({
        title: bucket.title,
        authors: bucket.authors,
        year: bucket.year,
        sources: bucket.sources,
        identifiers: {
          isbn: bucket.isbns,
          doi: bucket.doi,
          ia: bucket.archiveIds,
          openLibrary: bucket.openLibraryKey,
        },
        manifestations: bucket.manifestations,
        urls: bucket.urls,
        rrfScore: Math.round(bucket.rrfScore * 1_000_000) / 1_000_000,
      }),
    )
    .sort(compareWorks);
}

export function catalogWorkResult(work: CatalogWork) {
  return {
    title: work.title,
    authors: [...work.authors],
    year: work.year,
    sources: [...work.sources],
    identifiers: {
      isbn: [...work.identifiers.isbn],
      doi: work.identifiers.doi,
      ia: [...work.identifiers.ia],
      open_library: work.identifiers.openLibrary,
    },
    manifestations: work.manifestations.map((item) => ({
      md5: item.md5,
      format: item.format,
      file_name: item.fileName,
      size_bytes: item.sizeBytes,
      source: item.source,
      archive_id: item.archiveId,
    })),
    urls: [...work.urls],
    rrf_score: work.rrfScore,
  };
}

export function searchArchiveIdentifiers(
  records: readonly CatalogSourceRecord[],
  maxCount: number,
): ArchiveIdentifier[] {
  const openLibraryFirst: ArchiveIdentifier[] = [];
  const otherFirst: ArchiveIdentifier[] = [];
  for (const record of records) {
    const primary = record.archiveIds[0];
    if (primary === undefined) continue;
    if (record.source === "open-library") openLibraryFirst.push(primary);
    else otherFirst.push(primary);
  }
  const out: ArchiveIdentifier[] = [];
  const seen = new Set<string>();
  const tryPush = (archiveId: ArchiveIdentifier | undefined): boolean => {
    if (archiveId === undefined || seen.has(archiveId.value)) return false;
    seen.add(archiveId.value);
    out.push(archiveId);
    return out.length >= maxCount;
  };
  const maxPairs = Math.max(openLibraryFirst.length, otherFirst.length);
  for (let index = 0; index < maxPairs; index += 1) {
    if (tryPush(openLibraryFirst[index])) return out;
    if (tryPush(otherFirst[index])) return out;
  }
  return out;
}
