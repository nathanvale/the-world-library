import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import {
  readAgentChats,
  readAgentChat,
  streamAgentChat,
  sendToAgentChat,
  startAgentChat,
} from "./agent-chat.server";
import { isRecord } from "./book-card";
import {
  enrichmentFromEnvironment,
  enrichmentRequest,
} from "./book-enrichment.server";
import { bookPageFromEnvironment, bookPageRequest } from "./book-page.server";
import { getReader } from "./reader-server";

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

export const readBook = createServerFn({ method: "POST" })
  .validator(bookPageRequest)
  .handler(async ({ data }) => {
    await getReader();
    return bookPageFromEnvironment(data);
  });
