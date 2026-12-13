import type { CatalogRecord } from "./catalog-record.ts";

export const searchRankings = ["plain", "filler-last"] as const;

export type SearchRanking = (typeof searchRankings)[number];

const rankingSearchLimit = 100;

const smallWords = new Set(
  "a an and as at but by for from in into nor of on or per the to via vs with".split(
    " ",
  ),
);

const shopWords = new Set(
  "adult adults beginners blank book books cookbook diary edition ebook gift gifts guide hardcover idea ideas journal keyboard kids kindle lined log music notebook novel novela pages paperback perfect roman romanzo score sheet songbook songbooks workbook".split(
    " ",
  ),
);

const selfPublishers =
  /independently published|createspace|\bkdp\b|amazon digital|speedy publishing|\blulu\b|\bblurb\b|smashwords|draft2digital|bookrix|^unknown$/i;
const brandAuthors =
  /notebook|journal|publishing|coloring|colouring|puzzles|\bstore\b|\bbooks\b|press\b|mastery/i;
const derivedTitles =
  /^\s*(?:summary|study guide|test bank|workbook)\s+(?:of|for|on)\b|\bcopycat\b|\binspired by\b|^\s*summary\s*[:-]/i;
const asides = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g;
const listMarks = /\s+[-|–—·•/]\s+|\s*-{2,}\s*|\.\s+(?=[A-Z0-9])|\s*;\s*/;
const partMarks = /\s+[-|–—·•=]\s+|\s*-{2,}\s*|\s+\/\s+/;
const notWord = /[^\p{L}\p{N}_]+/gu;
const smallFileBytes = 1_000_000;
const longTitleWords = 10;
const fillerSigns = 2;

function wordsOf(text: string, keepSmall = true): string[] {
  return text
    .toLowerCase()
    .replace(notWord, " ")
    .split(" ")
    .filter((word) => word !== "" && (keepSmall || !smallWords.has(word)));
}

function contentWords(text: string): string[] {
  return wordsOf(text, false);
}

function splitTitle(text: string): { head: string; subtitle: string } {
  const tidied = text.replace(asides, " ").replace(/\s+/g, " ").trim();
  const colon = tidied.indexOf(":", 1);
  if (colon > 0) {
    return {
      head: tidied.slice(0, colon).trim(),
      subtitle: tidied.slice(colon + 1).trim(),
    };
  }
  const mark = partMarks.exec(tidied);
  if (mark !== null && mark.index > 0) {
    return {
      head: tidied.slice(0, mark.index).trim(),
      subtitle: tidied.slice(mark.index + mark[0].length).trim(),
    };
  }
  return { head: tidied, subtitle: "" };
}

function isListSubtitle(head: string, subtitle: string): boolean {
  if (subtitle.split(listMarks).filter(Boolean).length >= 3) return true;
  const words = contentWords(subtitle);
  if (words.length === 0) return false;
  const headWords = new Set(contentWords(head));
  const seen = new Set<string>();
  let stuffed = 0;
  for (const word of words) {
    if (headWords.has(word) || seen.has(word) || shopWords.has(word)) {
      stuffed += 1;
    }
    seen.add(word);
  }
  return stuffed * 2 > words.length || stuffed === words.length;
}

function looksLikeFiller(record: CatalogRecord): boolean {
  if (record.identifiers.goodreads.length > 0 || record.libraryHoldings > 0) {
    return false;
  }
  const { head, subtitle } = splitTitle(record.title);
  const signs = [
    selfPublishers.test(record.publisher),
    subtitle !== "" && isListSubtitle(head, subtitle),
    contentWords(record.title).length >= longTitleWords,
    record.publisher === "" && (record.filesizeBytes ?? 0) < smallFileBytes,
    brandAuthors.test(record.author),
    derivedTitles.test(record.title),
  ];
  return signs.filter(Boolean).length >= fillerSigns;
}

function workOf(record: CatalogRecord): string {
  const head = wordsOf(splitTitle(record.title).head).join(" ");
  const authors = [
    ...new Set(wordsOf(record.author).filter((word) => word.length > 1)),
  ]
    .sort()
    .slice(0, 3)
    .join(" ");
  return `${head}|${authors}`;
}

function fillerLast(records: readonly CatalogRecord[]): CatalogRecord[] {
  const savedWorks = new Set<string>();
  for (const record of records) {
    if (!looksLikeFiller(record)) savedWorks.add(workOf(record));
  }
  const kept: CatalogRecord[] = [];
  const filler: CatalogRecord[] = [];
  for (const record of records) {
    (savedWorks.has(workOf(record)) ? kept : filler).push(record);
  }
  return [...kept, ...filler];
}

export function parseSearchRanking(
  raw: string | undefined,
):
  | { readonly ok: true; readonly value: SearchRanking }
  | { readonly ok: false; readonly message: string } {
  const value = raw ?? "plain";
  const known = searchRankings.find((ranking) => ranking === value);
  if (known === undefined) {
    return {
      ok: false,
      message: `Invalid search ranking: expected ${searchRankings.join(" or ")}.`,
    };
  }
  return { ok: true, value: known };
}

export type SearchPage = { readonly from: number; readonly size: number };

export function searchPage(
  limit: number,
  offset: number,
  ranking: SearchRanking,
): SearchPage {
  if (ranking === "plain" || offset >= rankingSearchLimit) {
    return { from: offset, size: limit };
  }
  return { from: 0, size: Math.max(rankingSearchLimit, offset + limit) };
}

export function rankCatalogRecords(
  records: readonly CatalogRecord[],
  ranking: SearchRanking,
): CatalogRecord[] {
  if (ranking === "plain") return [...records];
  return [
    ...fillerLast(records.slice(0, rankingSearchLimit)),
    ...records.slice(rankingSearchLimit),
  ];
}
