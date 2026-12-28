import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { librarianScript } from "./librarian-world";
import { testFolder } from "./test-folder";

export const chatWithBooks = "11111111-1111-4111-8111-111111111111";
const otherChat = "22222222-2222-4222-8222-222222222222";
export const chatWithManyBooks = "33333333-3333-4333-8333-333333333333";
export const plainLongChat = "44444444-4444-4444-8444-444444444444";

type Listed = {
  readonly md5: string;
  readonly title: string;
  readonly author: string;
};

const listed: Listed[] = [
  {
    md5: "0a".repeat(16),
    title: "THE GARDEN YEAR: Planting a Small Patch Through Four Seasons",
    author: "Ada Fern",
  },
  {
    md5: "0b".repeat(16),
    title: "Rivers of Salt: Rivers - Salt - Sea Book - Gift - Journal",
    author: "Bo Lind",
  },
  { md5: "0c".repeat(16), title: "Quiet Harbours", author: "Cy Moss" },
  { md5: "0d".repeat(16), title: "The Long Table", author: "Di Rowe" },
];

const winterWords = [
  "Snow",
  "Ember",
  "Frost",
  "Lantern",
  "Hearth",
  "Pine",
  "Wool",
];

const manyListed: Listed[] = Array.from({ length: 35 }, (_, index) => ({
  md5: (index + 16).toString(16).padStart(2, "0").repeat(16),
  title: `${winterWords[index % winterWords.length] ?? "Snow"} Tales ${String(index + 1)}`,
  author: `Wren Hollis ${String(index + 1)}`,
}));

function recordsOf(chosen: readonly Listed[]) {
  return chosen.map((book, index) => ({
    ...book,
    id: `md5:${book.md5}`,
    year: "2001",
    languages: ["en"],
    extension: index % 2 === 0 ? "epub" : "pdf",
    filesize_bytes: 300_000 + index,
  }));
}

const books = recordsOf(listed);
const manyRecords = recordsOf(manyListed);
const firstShownBooks = 6;
export const manyBooks = manyRecords.length;
const everyBook = [...books, ...manyRecords];

export const firstBook = books[0]?.md5 ?? "";

function line(value: unknown): string {
  return JSON.stringify(value);
}

function plainTranscript(asked: string, said: readonly string[]): string {
  return [
    line({
      type: "user",
      uuid: "asked",
      message: { role: "user", content: `Reader: ${asked}` },
    }),
    ...said.map((text, index) =>
      line({
        type: "assistant",
        uuid: `said-${String(index)}`,
        message: { content: [{ type: "text", text }] },
      }),
    ),
  ].join("\n");
}

function transcript(
  asked: string,
  said: readonly string[],
  results: readonly unknown[] = books,
): string {
  const answers = said.map((text, index) =>
    line({
      type: "assistant",
      uuid: `said-${String(index)}`,
      message: { content: [{ type: "text", text }] },
    }),
  );
  return [
    line({
      type: "user",
      uuid: "asked",
      message: { role: "user", content: `Reader: ${asked}` },
    }),
    line({
      type: "assistant",
      uuid: "search",
      message: {
        content: [
          {
            type: "tool_use",
            id: "found",
            name: "mcp__books__search_catalog",
            input: { query: asked },
          },
        ],
      },
    }),
    line({
      type: "user",
      uuid: "results",
      message: {
        content: [
          {
            type: "tool_result",
            tool_use_id: "found",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  query: asked,
                  total: results.length,
                  results,
                }),
              },
            ],
          },
        ],
      },
    }),
    ...answers,
  ].join("\n");
}

export const firstSearch = "Books for a long winter";
export const librarianTurnMilliseconds = 3600;

function librarianTurn(): string {
  const [, ...turn] = transcript(
    firstSearch,
    [
      "I found thirty-five books for a long winter.",
      "The first few are novels.",
    ],
    manyRecords,
  ).split("\n");
  const after = [600, 1800, 2600, librarianTurnMilliseconds];
  return line(
    turn.map((said, index) => ({
      after: after[index] ?? librarianTurnMilliseconds,
      line: said,
    })),
  );
}

function write(path: string, text: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

function engineAnswer(id: unknown, wanted: unknown): Response {
  const record = everyBook.find((book) => book.id === wanted);
  return Response.json({
    jsonrpc: "2.0",
    id,
    result:
      record === undefined
        ? { isError: true, structuredContent: { error: "not found" } }
        : { structuredContent: { record } },
  });
}

type Rpc = { id?: unknown; params?: { arguments?: { id?: unknown } } };

let engine: ReturnType<typeof serveEngine> | null = null;

function startEngine() {
  engine ??= serveEngine();
  engine.unref();
  return engine;
}

function serveEngine() {
  return Bun.serve({
    port: 0,
    fetch: async (request) => {
      const rpc = (await request.json()) as Rpc;
      return engineAnswer(rpc.id, rpc.params?.arguments?.id);
    },
  });
}

type Known = "plain" | "rated" | "empty";

export const emptyBooks = [2, 8];

function knownOf(index: number): Known {
  return emptyBooks.includes(index) ? "empty" : "rated";
}

export const longBook = listed[3]?.md5 ?? "";

const longDescription = Array.from(
  { length: 9 },
  (_, index) =>
    `Chapter ${String(index + 1)} sets another place at the long table, and the meal runs late into a slow summer evening.`,
).join(" ");

function descriptionOf(book: Listed): string {
  return book.md5 === longBook
    ? longDescription
    : `${book.title} is a quiet book about ${book.author}'s year.`;
}

function writeEnrichment(booksWeb: string, book: Listed, known: Known) {
  write(
    join(booksWeb, "enrichment", `${book.md5}.json`),
    line({
      savedAt: Date.now(),
      enrichment: {
        description: known === "empty" ? null : descriptionOf(book),
        rating: known === "rated" ? { average: 4.2, count: 120 } : null,
      },
    }),
  );
}

function writeState(folder: string) {
  const state = join(folder, "state");
  const books_web = join(state, "nathanvale.com", "books-web");
  for (const book of everyBook) {
    write(join(books_web, "covers", `${book.md5}.none`), "");
  }
  for (const book of books) writeEnrichment(books_web, book, "plain");
  for (const [index, book] of manyRecords.entries()) {
    if (index < firstShownBooks) {
      writeEnrichment(books_web, book, knownOf(index));
    }
  }
  const chats = join(
    folder,
    "claude",
    "projects",
    join(books_web, "chats", "frames").replace(/[^A-Za-z0-9]/g, "-"),
  );
  const filler = Array.from({ length: 12 }, (_, index) =>
    `Here is a longer note number ${String(index)}. `.repeat(8),
  );
  const withBooks = join(chats, `${chatWithBooks}.jsonl`);
  write(
    withBooks,
    transcript("Gentle books about gardens", ["I found four.", ...filler]),
  );
  write(
    join(chats, `${chatWithManyBooks}.jsonl`),
    transcript(
      "Books for a long winter",
      ["I found thirty-five.", ...filler.slice(0, 3)],
      manyRecords,
    ),
  );
  write(
    join(chats, `${otherChat}.jsonl`),
    transcript("Books about rivers", ["Here are some."]),
  );
  const plainNotes = Array.from({ length: 18 }, (_, index) =>
    `Plain reading note number ${String(index + 1)} for a quiet winter afternoon by the window. `.repeat(
      5,
    ),
  );
  const plainLong = join(chats, `${plainLongChat}.jsonl`);
  write(
    plainLong,
    plainTranscript("Tell me about quiet winter reading", plainNotes),
  );
  const household = join(folder, "household.json");
  write(
    household,
    line({
      teamDomain: "frames.cloudflareaccess.com",
      audience: "0".repeat(64),
      publicOrigin: "https://frames.invalid",
      readers: [
        { id: "frames", name: "Frame", email: "frames@example.invalid" },
      ],
    }),
  );
  const librarian = join(folder, "librarian");
  write(join(librarian, "turn.json"), librarianTurn());
  const bin = join(folder, "bin");
  write(
    join(bin, "hc"),
    `#!/bin/sh\nexec "${process.execPath}" "${librarianScript}" "$@"\n`,
  );
  chmodSync(join(bin, "hc"), 0o755);
  write(join(folder, "librarian.env"), "");
  return {
    state,
    household,
    bin,
    librarian,
    transcripts: chats,
    envFile: join(folder, "librarian.env"),
    withBooks,
    plainLong,
    enrichManyBooks: () => {
      for (const [index, book] of manyRecords.entries()) {
        if (index >= firstShownBooks) {
          writeEnrichment(books_web, book, knownOf(index));
        }
      }
    },
  };
}

type App = { fetch: (request: Request) => Promise<Response> | Response };

const ownFetch = globalThis.fetch;

function onlyThisMachine(): typeof fetch {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/;
  return Object.assign(
    (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      return local.test(url.hostname)
        ? ownFetch(input, init)
        : Promise.resolve(new Response(null, { status: 503 }));
    },
    ownFetch,
  );
}

export async function startWorld() {
  globalThis.fetch = onlyThisMachine();
  const folder = testFolder("books-web-frames-");
  const {
    state,
    household,
    bin,
    librarian,
    transcripts,
    envFile,
    withBooks,
    plainLong,
    enrichManyBooks,
  } = writeState(folder);
  const catalogue = startEngine();
  Object.assign(process.env, {
    XDG_STATE_HOME: state,
    CLAUDE_CONFIG_DIR: join(folder, "claude"),
    BOOKS_WEB_HOUSEHOLD: household,
    BOOKS_WEB_DEV_READER: "frames",
    WORLD_LIBRARY_MCP_URL: catalogue.url.href,
    WORLD_LIBRARY_MCP_KEY: "frames",
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    BOOKS_WEB_ENV_FILE: envFile,
    BOOKS_WEB_FRAMES_LIBRARIAN: librarian,
    BOOKS_WEB_FRAMES_TRANSCRIPTS: transcripts,
  });
  const built = join(import.meta.dir, "..", "..", "dist");
  const app = (
    (await import(join(built, "server", "server.js"))) as {
      default: App;
    }
  ).default;
  const server = Bun.serve({
    port: 0,
    idleTimeout: 60,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      if (path.startsWith("/books/"))
        return new Response(null, { status: 403 });
      const file = Bun.file(join(built, "client", path));
      if (path.startsWith("/assets/") && (await file.exists())) {
        return new Response(file);
      }
      return app.fetch(request);
    },
  });
  return {
    base: server.url.origin,
    enrichManyBooks,
    librarianSays: (text: string) => {
      const before = readFileSync(withBooks, "utf8");
      appendFileSync(
        withBooks,
        `\n${line({
          type: "assistant",
          uuid: `later-${String(Date.now())}`,
          message: { content: [{ type: "text", text }] },
        })}`,
      );
      return () => {
        writeFileSync(withBooks, before);
      };
    },
    librarianSaysPlain: (text: string) => {
      const before = readFileSync(plainLong, "utf8");
      appendFileSync(
        plainLong,
        `\n${line({
          type: "assistant",
          uuid: `later-${String(Date.now())}`,
          message: { content: [{ type: "text", text }] },
        })}`,
      );
      return () => {
        writeFileSync(plainLong, before);
      };
    },
    stop: () => {
      void server.stop(true);
    },
  };
}
