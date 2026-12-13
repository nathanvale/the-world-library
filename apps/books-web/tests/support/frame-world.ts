import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { testFolder } from "./test-folder";

export const chatWithBooks = "11111111-1111-4111-8111-111111111111";
const otherChat = "22222222-2222-4222-8222-222222222222";

const books = [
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
].map((book, index) => ({
  ...book,
  id: `md5:${book.md5}`,
  year: "2001",
  languages: ["en"],
  extension: index % 2 === 0 ? "epub" : "pdf",
  filesize_bytes: 300_000 + index,
}));

export const firstBook = books[0]?.md5 ?? "";

function line(value: unknown): string {
  return JSON.stringify(value);
}

function transcript(asked: string, said: readonly string[]): string {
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
                  total: books.length,
                  results: books,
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

function write(path: string, text: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

function engineAnswer(id: unknown, wanted: unknown): Response {
  const record = books.find((book) => book.id === wanted);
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

function startEngine() {
  return Bun.serve({
    port: 0,
    fetch: async (request) => {
      const rpc = (await request.json()) as Rpc;
      return engineAnswer(rpc.id, rpc.params?.arguments?.id);
    },
  });
}

function writeState(folder: string) {
  const state = join(folder, "state");
  const books_web = join(state, "nathanvale.com", "books-web");
  for (const book of books) {
    write(join(books_web, "covers", `${book.md5}.none`), "");
    write(
      join(books_web, "enrichment", `${book.md5}.json`),
      line({
        savedAt: Date.now(),
        enrichment: {
          description: `${book.title} is a quiet book about ${book.author}'s year.`,
          rating: null,
        },
      }),
    );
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
    join(chats, `${otherChat}.jsonl`),
    transcript("Books about rivers", ["Here are some."]),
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
  const bin = join(folder, "bin");
  write(join(bin, "hc"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "hc"), 0o755);
  return { state, household, bin, withBooks };
}

type App = { fetch: (request: Request) => Promise<Response> | Response };

export async function startWorld() {
  const folder = testFolder("books-web-frames-");
  const { state, household, bin, withBooks } = writeState(folder);
  const engine = startEngine();
  Object.assign(process.env, {
    XDG_STATE_HOME: state,
    CLAUDE_CONFIG_DIR: join(folder, "claude"),
    BOOKS_WEB_HOUSEHOLD: household,
    BOOKS_WEB_DEV_READER: "frames",
    WORLD_LIBRARY_MCP_URL: engine.url.href,
    WORLD_LIBRARY_MCP_KEY: "frames",
    PATH: `${bin}:${process.env.PATH ?? ""}`,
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
    stop: () => {
      void server.stop(true);
      void engine.stop(true);
    },
  };
}
