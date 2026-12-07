import { afterEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { runInProcess } from "agent-cli-kernel";
import type { CatalogSourceHosts } from "../src/catalog-sources.ts";
import { createLibraryCli } from "../src/commands.ts";
import { parseMilliseconds } from "../src/fast-download.ts";
import { testFolder } from "./support/test-folder.ts";

const PDF_MD5 = "d6e1dc51a50726f00ec438af21952a45";
const EPUB_MD5 = "0123456789abcdef0123456789abcdef";
const SECRET_KEY = "search-must-never-leak-this-key";

const activeServers: Array<{ stop(closeActiveConnections?: boolean): void }> =
  [];
const tempFolders: string[] = [];

afterEach(() => {
  while (activeServers.length > 0) {
    activeServers.pop()?.stop(true);
  }
  while (tempFolders.length > 0) {
    const folder = tempFolders.pop();
    if (folder !== undefined) {
      rmSync(folder, { recursive: true, force: true });
    }
  }
});

function startServer(
  handler: (request: Request) => Response | Promise<Response>,
) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: handler,
  });
  activeServers.push(server);
  return server;
}

function makeStateRoot(): string {
  const folder = testFolder("catalog-search-state-");
  tempFolders.push(folder);
  return folder;
}

async function runSearch(
  argv: readonly string[],
  options: {
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly searchOrigins: Partial<CatalogSourceHosts>;
    readonly searchTimeoutMs?: number;
    readonly enrichmentConcurrency?: number;
    readonly maxSearchBytes?: number;
    readonly maxMetadataBytes?: number;
  },
) {
  const timeout =
    options.searchTimeoutMs === undefined
      ? undefined
      : parseMilliseconds(options.searchTimeoutMs);
  if (timeout !== undefined && !timeout.ok) {
    throw new Error(timeout.message);
  }
  const cli = createLibraryCli({
    env: options.env ?? {},
    stateRoot: makeStateRoot(),
    searchOrigins: options.searchOrigins,
    searchTimeoutMs: timeout?.value,
    enrichmentConcurrency: options.enrichmentConcurrency,
    maxSearchBytes: options.maxSearchBytes,
    maxMetadataBytes: options.maxMetadataBytes,
  });
  const ran = await runInProcess(cli.contract, cli.setup)(argv);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected envelope, got ${ran.kind}.`);
  }
  return ran.envelope.result;
}

describe("search command through agent-cli-kernel", () => {
  test("fans out across all 5 sources, enriches MD5s, sends Polite Pool headers, and never leaks membership key", async () => {
    const seenRequests: Array<{
      readonly url: string;
      readonly userAgent: string | null;
      readonly rawHeaders: string;
    }> = [];

    const recordRequest = (request: Request) => {
      seenRequests.push({
        url: request.url,
        userAgent: request.headers.get("user-agent"),
        rawHeaders: JSON.stringify(
          Object.fromEntries(request.headers.entries()),
        ),
      });
    };

    const iaServer = startServer((request) => {
      recordRequest(request);
      const url = new URL(request.url);
      if (url.pathname === "/advancedsearch.php") {
        return Response.json({
          response: {
            docs: [
              {
                identifier: "dune_frank_herbert",
                title: "Dune",
                creator: "Frank Herbert",
                year: "1965",
                isbn: ["9780441172719"],
              },
            ],
          },
        });
      }
      if (url.pathname === "/metadata/dune_frank_herbert") {
        return Response.json({
          files: [
            { name: "dune_meta.xml", md5: EPUB_MD5, size: "500" },
            { name: "dune.pdf", md5: PDF_MD5, size: "12345" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    });

    const openLibraryServer = startServer((request) => {
      recordRequest(request);
      return Response.json({
        docs: [
          {
            key: "/works/OL893415W",
            title: "Dune",
            author_name: ["Frank Herbert"],
            first_publish_year: 1965,
            isbn: ["9780441172719"],
            ia: ["dune_frank_herbert"],
          },
        ],
      });
    });

    const gutendexServer = startServer((request) => {
      recordRequest(request);
      return Response.json({
        results: [
          {
            id: 42,
            title: "The Time Machine",
            authors: [{ name: "H. G. Wells" }],
          },
        ],
      });
    });

    const crossrefServer = startServer((request) => {
      recordRequest(request);
      return Response.json({
        message: {
          items: [
            {
              DOI: "10.1000/dune-study",
              title: ["Ecology of Dune"],
              author: [{ given: "Jane", family: "Doe" }],
              issued: { "date-parts": [[2020]] },
            },
          ],
        },
      });
    });

    const openAlexServer = startServer((request) => {
      recordRequest(request);
      return Response.json({
        results: [
          {
            id: "https://openalex.org/W1",
            doi: "https://doi.org/10.1000/dune-study",
            display_name: "Ecology of Dune",
            publication_year: 2020,
            authorships: [{ author: { display_name: "Jane Doe" } }],
            open_access: { oa_url: "https://oa.example/dune-study.pdf" },
          },
        ],
      });
    });

    const origins: CatalogSourceHosts = {
      "internet-archive": iaServer.url.origin,
      "open-library": openLibraryServer.url.origin,
      gutendex: gutendexServer.url.origin,
      crossref: crossrefServer.url.origin,
      openalex: openAlexServer.url.origin,
    };

    const result = await runSearch(["search", "dune", "--json"], {
      env: {
        WORLD_LIBRARY_API_KEY: SECRET_KEY,
        WORLD_LIBRARY_MAILTO: "reader@example.org",
      },
      searchOrigins: origins,
    });

    expect(result).toMatchObject({
      exitCode: 0,
      outcome: "success",
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        query: "dune",
        sources_queried: [
          "internet-archive",
          "open-library",
          "gutendex",
          "crossref",
          "openalex",
        ],
        source_errors: [],
      },
    });

    const data = JSON.stringify(result.data);
    expect(data).toContain(PDF_MD5);
    expect(data).not.toContain("dune_meta.xml");
    expect(data).not.toContain(SECRET_KEY);

    expect(seenRequests.length).toBe(6);
    for (const req of seenRequests) {
      expect(req.url).not.toContain(SECRET_KEY);
      expect(req.rawHeaders).not.toContain(SECRET_KEY);
      expect(req.userAgent).toContain("mailto:reader@example.org");
    }
    const crossrefReq = seenRequests.find((req) =>
      req.url.startsWith(crossrefServer.url.origin),
    );
    expect(crossrefReq?.url).toContain("mailto=reader%40example.org");
    const iaSearchReq = seenRequests.find((req) =>
      req.url.includes("/advancedsearch.php"),
    );
    expect(new URL(iaSearchReq?.url ?? "").searchParams.get("q")).toBe(
      "(dune) AND mediatype:texts",
    );

    const md5Only = await runSearch(
      ["search", "dune", "--only-with-md5", "--json"],
      {
        env: { WORLD_LIBRARY_API_KEY: SECRET_KEY },
        searchOrigins: origins,
      },
    );
    expect(md5Only).toMatchObject({
      exitCode: 0,
      data: {
        results: [
          {
            title: "Dune",
            manifestations: [{ md5: PDF_MD5, format: "pdf" }],
          },
        ],
      },
    });
  });

  test("honours --source filter without contacting unselected sources", async () => {
    let iaHits = 0;
    let crossrefHits = 0;
    const iaServer = startServer(() => {
      iaHits += 1;
      return Response.json({ response: { docs: [] } });
    });
    const crossrefServer = startServer(() => {
      crossrefHits += 1;
      return Response.json({
        message: {
          items: [{ DOI: "10.1000/x", title: ["Only Crossref"] }],
        },
      });
    });

    const result = await runSearch(
      ["search", "test", "--source", "crossref", "--json"],
      {
        searchOrigins: {
          "internet-archive": iaServer.url.origin,
          crossref: crossrefServer.url.origin,
        },
      },
    );

    expect(result).toMatchObject({
      exitCode: 0,
      data: {
        sources_queried: ["crossref"],
        results: [{ title: "Only Crossref" }],
      },
    });
    expect(iaHits).toBe(0);
    expect(crossrefHits).toBe(1);
  });

  test("bounds metadata enrichment concurrency and deduplicates shared IA identifiers", async () => {
    let activeEnrichments = 0;
    let peakEnrichments = 0;
    const enrichedIds: string[] = [];
    const pendingReleases: Array<() => void> = [];

    const iaServer = startServer((request) => {
      const url = new URL(request.url);
      if (url.pathname === "/advancedsearch.php") {
        return Response.json({
          response: {
            docs: [
              { identifier: "item_1", title: "Book 1" },
              { identifier: "item_2", title: "Book 2" },
              { identifier: "item_3", title: "Book 3" },
              { identifier: "item_4", title: "Book 4" },
              { identifier: "item_5", title: "Book 5" },
            ],
          },
        });
      }
      const id = url.pathname.replace("/metadata/", "");
      enrichedIds.push(id);
      activeEnrichments += 1;
      if (activeEnrichments > peakEnrichments) {
        peakEnrichments = activeEnrichments;
      }
      return new Promise<Response>((resolveResponse) => {
        const release = () => {
          activeEnrichments -= 1;
          resolveResponse(
            Response.json({
              files: [{ name: `${id}.pdf`, md5: PDF_MD5, size: "100" }],
            }),
          );
        };
        pendingReleases.push(release);
        queueMicrotask(() => {
          const next = pendingReleases.shift();
          next?.();
        });
      });
    });

    const olServer = startServer(() =>
      Response.json({
        docs: [
          { key: "/works/OL1W", title: "Book 1", ia: ["item_1"] },
          { key: "/works/OL2W", title: "OL Exclusive", ia: ["ol_only_item"] },
        ],
      }),
    );

    const result = await runSearch(
      [
        "search",
        "books",
        "--source",
        "internet-archive",
        "--source",
        "open-library",
        "--limit",
        "4",
        "--json",
      ],
      {
        searchOrigins: {
          "internet-archive": iaServer.url.origin,
          "open-library": olServer.url.origin,
        },
        enrichmentConcurrency: 2,
      },
    );

    expect(result.exitCode).toBe(0);
    expect(peakEnrichments).toBeLessThanOrEqual(2);
    expect(enrichedIds).toEqual(["item_1", "ol_only_item", "item_2", "item_3"]);
  });

  test("degrades gracefully with source_errors when some sources fail or exceed byte cap", async () => {
    const healthy = startServer(() =>
      Response.json({
        results: [{ id: 7, title: "Healthy Hit", authors: [] }],
      }),
    );
    const broken500 = startServer(
      () => new Response("internal error", { status: 500 }),
    );
    const oversized = startServer(() =>
      Response.json({ docs: [{ title: "x".repeat(500) }] }),
    );
    const stalled = startServer(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );

    const result = await runSearch(
      [
        "search",
        "resilience",
        "--source",
        "gutendex",
        "--source",
        "crossref",
        "--source",
        "open-library",
        "--source",
        "openalex",
        "--json",
      ],
      {
        searchOrigins: {
          gutendex: healthy.url.origin,
          crossref: broken500.url.origin,
          "open-library": oversized.url.origin,
          openalex: stalled.url.origin,
        },
        searchTimeoutMs: 50,
        maxSearchBytes: 200,
      },
    );

    expect(result).toMatchObject({
      exitCode: 0,
      outcome: "success",
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        results: [{ title: "Healthy Hit", sources: ["gutendex"] }],
      },
    });
    const serialized = JSON.stringify(result.data);
    expect(serialized).toContain("HTTP 500");
    expect(serialized).toContain("exceeded 200 byte limit");
  });

  test("refuses with DOMAIN_LIBRARY_UPSTREAM_REFUSED when all selected sources fail", async () => {
    const failing = startServer(() => new Response("down", { status: 503 }));
    const result = await runSearch(
      ["search", "outage", "--source", "gutendex", "--json"],
      { searchOrigins: { gutendex: failing.url.origin } },
    );

    expect(result).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_UPSTREAM_REFUSED",
      data: null,
    });
  });

  test("refuses blank query with DOMAIN_LIBRARY_INVALID_INPUT and unknown source with exit 2", async () => {
    const unused = startServer(() => Response.json({}));
    const blank = await runSearch(["search", "   ", "--json"], {
      searchOrigins: { gutendex: unused.url.origin },
    });
    expect(blank).toMatchObject({
      exitCode: 3,
      outcome: "refused",
      causeCode: "DOMAIN_LIBRARY_INVALID_INPUT",
      data: null,
    });

    const badSource = await runSearch(
      ["search", "dune", "--source", "unknown-engine", "--json"],
      { searchOrigins: { gutendex: unused.url.origin } },
    );
    expect(badSource).toMatchObject({
      exitCode: 2,
      causeCode: "USAGE_INVALID_INVOCATION",
    });
  });
});
