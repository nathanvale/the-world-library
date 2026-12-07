import { describe, expect, test } from "bun:test";
import { rankCatalogWorks } from "../src/catalog-rank.ts";
import { parseSearchLimit, parseSearchQuery } from "../src/catalog-search.ts";
import { readSourceResult } from "../src/catalog-sources.ts";
import {
  type CatalogManifestation,
  type CatalogSourceRecord,
  parseArchiveIdentifier,
  parseArchiveManifestations,
} from "../src/catalog-work.ts";

const PDF_MD5 = "d6e1dc51a50726f00ec438af21952a45";
const EPUB_MD5 = "0123456789abcdef0123456789abcdef";

function makeChunkedResponse(chunks: readonly Uint8Array[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  return new Response(stream);
}

describe("catalog search input parsers and bounded JSON reader", () => {
  test("parseSearchQuery enforces non-empty and 512-char boundary", () => {
    expect(parseSearchQuery("  dune  ")).toMatchObject({
      ok: true,
      value: { value: "dune" },
    });
    expect(parseSearchQuery("a".repeat(512)).ok).toBe(true);
    expect(parseSearchQuery("a".repeat(513)).ok).toBe(false);
    expect(parseSearchQuery("   ")).toEqual({
      ok: false,
      message: "Invalid search query: expected a non-empty query string.",
    });
  });

  test("parseSearchLimit enforces 1..20 boundaries and default 5", () => {
    expect(parseSearchLimit(undefined)).toMatchObject({
      ok: true,
      value: { value: 5 },
    });
    expect(parseSearchLimit(1).ok).toBe(true);
    expect(parseSearchLimit(20).ok).toBe(true);
    expect(parseSearchLimit(0).ok).toBe(false);
    expect(parseSearchLimit(21).ok).toBe(false);
    expect(parseSearchLimit(-1).ok).toBe(false);
    expect(parseSearchLimit(2.5).ok).toBe(false);
  });

  test("parseArchiveIdentifier rejects path traversal and unsafe characters", () => {
    expect(parseArchiveIdentifier("dune_1965.ed-1")).toMatchObject({
      ok: true,
      value: { value: "dune_1965.ed-1" },
    });
    expect(parseArchiveIdentifier("../secret").ok).toBe(false);
    expect(parseArchiveIdentifier("foo..bar").ok).toBe(false);
    expect(parseArchiveIdentifier("a/b").ok).toBe(false);
    expect(parseArchiveIdentifier("..").ok).toBe(false);
    expect(parseArchiveIdentifier("id?q=1").ok).toBe(false);
    expect(parseArchiveIdentifier("   ").ok).toBe(false);
  });

  test("readSourceResult decodes split multibyte UTF-8 and enforces exact byte cap", async () => {
    const jsonBytes = new TextEncoder().encode(
      JSON.stringify({ title: "Café — résumé 📚" }),
    );
    const splitIndex = jsonBytes.indexOf(0xc3) + 1;
    const response = makeChunkedResponse([
      jsonBytes.subarray(0, splitIndex),
      jsonBytes.subarray(splitIndex),
    ]);
    const exactFit = await readSourceResult({
      response,
      maxBytes: jsonBytes.byteLength,
    });
    expect(exactFit).toEqual({
      ok: true,
      body: { title: "Café — résumé 📚" },
    });

    const overCap = await readSourceResult({
      response: makeChunkedResponse([jsonBytes]),
      maxBytes: jsonBytes.byteLength - 1,
    });
    expect(overCap).toEqual({
      ok: false,
      message: `Upstream response exceeded ${String(jsonBytes.byteLength - 1)} byte limit.`,
    });
  });

  test("parseArchiveManifestations keeps book formats with valid MD5 and filters metadata files", () => {
    const archiveId = parseArchiveIdentifier("sample_book_1965");
    expect(archiveId.ok).toBe(true);
    if (!archiveId.ok) return;

    const manifestations = parseArchiveManifestations(
      {
        files: [
          { name: "sample_meta.xml", md5: PDF_MD5, size: "1234" },
          { name: "cover.jpg", md5: EPUB_MD5, size: "456" },
          {
            name: "book_encrypted.pdf",
            md5: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            size: "9000",
          },
          {
            name: "book_lcp.epub",
            md5: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            size: "4200",
          },
          {
            name: "book_djvu.txt",
            md5: "cccccccccccccccccccccccccccccccc",
            size: "1100",
          },
          { name: "book.pdf", md5: PDF_MD5.toUpperCase(), size: "9000" },
          { name: "duplicate.pdf", md5: PDF_MD5, size: "9000" },
          { name: "book.epub", md5: EPUB_MD5, size: 4200 },
          { name: "bad_hash.pdf", md5: "not-an-md5", size: "100" },
        ],
      },
      archiveId.value,
    );

    expect(manifestations).toEqual([
      {
        md5: PDF_MD5,
        format: "pdf",
        fileName: "book.pdf",
        sizeBytes: 9000,
        source: "internet-archive",
        archiveId: "sample_book_1965",
      },
      {
        md5: EPUB_MD5,
        format: "epub",
        fileName: "book.epub",
        sizeBytes: 4200,
        source: "internet-archive",
        archiveId: "sample_book_1965",
      },
    ]);
  });
});

describe("record linkage and Reciprocal Rank Fusion", () => {
  test("links duplicates by DOI, ISBN, IA id, and title+author and ranks by exact RRF", () => {
    const iaId = parseArchiveIdentifier("shared_ia_book");
    expect(iaId.ok).toBe(true);
    if (!iaId.ok) return;

    const records: CatalogSourceRecord[] = [
      {
        source: "internet-archive",
        rank: 1,
        title: "The Left Hand of Darkness",
        authors: ["Ursula K. Le Guin"],
        year: 1969,
        isbns: ["9780441478125"],
        doi: null,
        archiveIds: [iaId.value],
        openLibraryKey: null,
        urls: ["https://archive.org/details/shared_ia_book"],
      },
      {
        source: "open-library",
        rank: 1,
        title: "The Left Hand of Darkness",
        authors: ["Ursula K. Le Guin"],
        year: 1969,
        isbns: ["9780441478125"],
        doi: null,
        archiveIds: [iaId.value],
        openLibraryKey: "/works/OL1W",
        urls: ["https://openlibrary.org/works/OL1W"],
      },
      {
        source: "crossref",
        rank: 1,
        title: "Attention Is All You Need",
        authors: ["Ashish Vaswani"],
        year: 2017,
        isbns: [],
        doi: "10.48550/arxiv.1706.03762",
        archiveIds: [],
        openLibraryKey: null,
        urls: ["https://doi.org/10.48550/arxiv.1706.03762"],
      },
      {
        source: "openalex",
        rank: 2,
        title: "Attention Is All You Need (Preprint)",
        authors: ["A. Vaswani"],
        year: 2017,
        isbns: [],
        doi: "10.48550/arxiv.1706.03762",
        archiveIds: [],
        openLibraryKey: null,
        urls: ["https://arxiv.org/abs/1706.03762"],
      },
      {
        source: "gutendex",
        rank: 1,
        title: "Frankenstein",
        authors: ["Mary Shelley"],
        year: null,
        isbns: [],
        doi: null,
        archiveIds: [],
        openLibraryKey: null,
        urls: ["https://www.gutenberg.org/ebooks/84"],
      },
    ];

    const manifestations = new Map<string, readonly CatalogManifestation[]>([
      [
        "shared_ia_book",
        [
          {
            md5: PDF_MD5,
            format: "pdf",
            fileName: "left-hand.pdf",
            sizeBytes: 1200,
            source: "internet-archive",
            archiveId: "shared_ia_book",
          },
        ],
      ],
    ]);

    const ranked = rankCatalogWorks({
      records,
      manifestationsByArchive: manifestations,
    });

    expect(ranked).toHaveLength(3);
    expect(ranked[0]).toMatchObject({
      title: "The Left Hand of Darkness",
      sources: ["internet-archive", "open-library"],
      rrfScore: Math.round((1 / 61 + 1 / 61) * 1_000_000) / 1_000_000,
      manifestations: [{ md5: PDF_MD5, format: "pdf" }],
    });
    expect(ranked[1]).toMatchObject({
      title: "Attention Is All You Need",
      sources: ["crossref", "openalex"],
      rrfScore: Math.round((1 / 61 + 1 / 62) * 1_000_000) / 1_000_000,
      manifestations: [],
    });
    expect(ranked[2]).toMatchObject({
      title: "Frankenstein",
      sources: ["gutendex"],
      rrfScore: Math.round((1 / 61) * 1_000_000) / 1_000_000,
    });
  });
});
