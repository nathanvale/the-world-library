import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatalogRecord } from "../src/catalog-record.ts";
import { rankCatalogRecords } from "../src/search-ranking.ts";

const rerun =
  "rerun: bun test packages/the-world-library/tests/search-ranking-limits.test.ts";
const labelsFile = join(import.meta.dir, "search-ranking-labels.json");
const shownResults = 10;

type LabelledRecord = {
  readonly record: CatalogRecord;
  readonly label: string | null;
};

type LabelledSearch = {
  readonly query: string;
  readonly records: LabelledRecord[];
};

function labelledRecord(row: unknown, index: number): LabelledRecord {
  if (!Array.isArray(row) || row.length !== 7) {
    throw new Error(`fixture row ${String(index)} is not a 7-field array`);
  }
  const fields: readonly unknown[] = row;
  const [title, author, publisher, filesizeBytes, goodreads, holdings, label] =
    fields;
  return {
    record: {
      id: String(index),
      md5: null,
      title: String(title),
      author: String(author),
      publisher: String(publisher),
      edition: "",
      year: null,
      languages: [],
      extension: null,
      filesizeBytes: Number(filesizeBytes),
      contentType: null,
      description: "",
      identifiers: {
        isbn10: [],
        isbn13: [],
        doi: [],
        openLibrary: [],
        goodreads: goodreads === 1 ? ["1"] : [],
      },
      libraryHoldings: Number(holdings),
      score: null,
    },
    label: typeof label === "string" ? label : null,
  };
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function readSearches(): LabelledSearch[] {
  const body: unknown = JSON.parse(readFileSync(labelsFile, "utf8"));
  return listOf(Reflect.get(Object(body), "searches")).map((search) => ({
    query: String(Reflect.get(Object(search), "query")),
    records: listOf(Reflect.get(Object(search), "records")).map(labelledRecord),
  }));
}

const searches = readSearches();

function isReal(label: string | null): boolean {
  return label?.startsWith("R") ?? false;
}

function measure() {
  let buriedReal = 0;
  let buriedOnTarget = 0;
  let plainFiller = 0;
  let rankedFiller = 0;
  for (const search of searches) {
    const labelOf = new Map(
      search.records.map((each) => [each.record.id, each.label]),
    );
    const plain = search.records
      .slice(0, shownResults)
      .map((each) => each.record.id);
    const ranked = rankCatalogRecords(
      search.records.map((each) => each.record),
      "filler-last",
    )
      .slice(0, shownResults)
      .map((each) => each.id);
    const pushedOut = plain.filter(
      (id) => !ranked.includes(id) && isReal(labelOf.get(id) ?? null),
    );
    if (pushedOut.length > 0) buriedReal += 1;
    if (pushedOut.some((id) => labelOf.get(id)?.includes("t"))) {
      buriedOnTarget += 1;
    }
    const filler = (ids: string[]) =>
      ids.filter((id) => labelOf.get(id)?.startsWith("F")).length;
    plainFiller += filler(plain);
    rankedFiller += filler(ranked);
  }
  return { buriedReal, buriedOnTarget, plainFiller, rankedFiller };
}

describe("filler-last limits on the labelled searches", () => {
  const measured = measure();
  const per100 = (count: number) => (100 * count) / searches.length;

  test("the fixture holds 60 labelled searches with every shown result labelled", () => {
    expect(searches.length, rerun).toBe(60);
    const unlabelled = searches.flatMap((search) =>
      search.records
        .slice(0, shownResults)
        .filter((each) => each.label === null)
        .map(() => search.query),
    );
    expect(unlabelled, rerun).toEqual([]);
  });

  test("at most 2 per 100 searches push the searched-for book out of the top 10", () => {
    expect(per100(measured.buriedOnTarget), rerun).toBeLessThanOrEqual(2);
  });

  test("at most 5 per 100 searches push any real book out of the top 10", () => {
    expect(per100(measured.buriedReal), rerun).toBeLessThanOrEqual(5);
  });

  test("filler-last takes filler out of the top 10", () => {
    expect(
      measured.plainFiller - measured.rankedFiller,
      rerun,
    ).toBeGreaterThanOrEqual(8);
  });
});
