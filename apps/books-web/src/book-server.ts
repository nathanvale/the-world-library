import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import {
  readAgentChats,
  readAgentChat,
  streamAgentChat,
  sendToAgentChat,
  startAgentChat,
} from "./agent-chat.server";
import { setTimeout as delay } from "node:timers/promises";
import { type BookCard, isRecord } from "./book-card";
import {
  type Enrichment,
  enrichmentFromEnvironment,
  enrichmentRequest,
  readEnrichments,
} from "./book-enrichment.server";
import type { ChatMessage } from "./chat-thread";
import { bookWorks } from "./book-work";
import { bookPageFromEnvironment, bookPageRequest } from "./book-page.server";
import { getReader } from "./reader-server";
import type { Reader } from "./reader-assertion";
import { readReaderPage } from "./reader-state.server";

function sessionOf(input: unknown): string {
  if (typeof input !== "string" || input.length > 64) {
    throw new Error("Unknown chat");
  }
  return input;
}

export const startChat = createServerFn({ method: "POST" }).handler(async () =>
  startAgentChat(await getReader()),
);

export const readChats = createServerFn({ method: "POST" }).handler(async () =>
  readAgentChats(await getReader()),
);

async function openChat(reader: Reader, session: string) {
  try {
    return { session, chat: await readAgentChat(reader, session) };
  } catch {
    return null;
  }
}

function chatBookMd5s(messages: readonly ChatMessage[]): string[] {
  return messages.flatMap((message) =>
    message.kind === "books"
      ? message.search.books.flatMap((book) =>
          book.md5 === null ? [] : [book.md5],
        )
      : [],
  );
}

export const readChatPage = createServerFn({ method: "POST" }).handler(
  async () => {
    const reader = await getReader();
    const [page, chats] = await Promise.all([
      readReaderPage(reader),
      readAgentChats(reader),
    ]);
    return { reader: page, chats };
  },
);

export const readOpenChat = createServerFn({ method: "POST" })
  .validator(sessionOf)
  .handler(async ({ data }) => {
    const open = await openChat(await getReader(), data);
    if (open === null) return null;
    const enrichment = await readEnrichments(chatBookMd5s(open.chat.messages));
    return { ...open, enrichment };
  });

export const readChat = createServerFn({ method: "POST" })
  .validator(sessionOf)
  .handler(async ({ data }) => readAgentChat(await getReader(), data));

export const streamChat = createServerFn({ method: "POST" })
  .validator(sessionOf)
  .handler(async function* ({ data }) {
    yield* streamAgentChat(await getReader(), data, getRequest().signal);
  });

export const sendToChat = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const session = isRecord(input) ? sessionOf(input.session) : "";
    const text = isRecord(input) ? input.text : undefined;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new Error("Type what you are looking for");
    }
    return { session, text };
  })
  .handler(async ({ data }) =>
    sendToAgentChat(await getReader(), data.session, data.text),
  );

export const readEnrichment = createServerFn({ method: "POST" })
  .validator(enrichmentRequest)
  .handler(async ({ data }) => {
    await getReader();
    return enrichmentFromEnvironment(data);
  });

const longestEnrichmentWait = 250;

async function enrichmentInTime(book: BookCard): Promise<Enrichment | null> {
  const [work] = bookWorks([book]);
  if (work === undefined || book.md5 === null) return null;
  const known = enrichmentFromEnvironment({
    editions: [book.md5],
    title: work.title,
    author: work.author,
  }).catch(() => null);
  return Promise.race([known, delay(longestEnrichmentWait).then(() => null)]);
}

export const readBook = createServerFn({ method: "POST" })
  .validator(bookPageRequest)
  .handler(async ({ data }) => {
    await getReader();
    const book = await bookPageFromEnvironment(data);
    if (book === null) return null;
    return { book, enrichment: await enrichmentInTime(book) };
  });
