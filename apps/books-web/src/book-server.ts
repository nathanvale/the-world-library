import { createServerFn } from "@tanstack/react-start";
import {
  readAgentChats,
  readAgentChat,
  sendToAgentChat,
  startAgentChat,
} from "./agent-chat.server";
import { isRecord } from "./book-card";
import {
  bookEngineSettingsFromEnvironment,
  createBookEngine,
} from "./book-engine.server";

function engine() {
  return createBookEngine(bookEngineSettingsFromEnvironment());
}

function sessionOf(input: unknown): string {
  if (typeof input !== "string" || input.length > 64) {
    throw new Error("Unknown chat");
  }
  return input;
}

export const startChat = createServerFn({ method: "POST" }).handler(() =>
  startAgentChat(),
);

export const readChats = createServerFn({ method: "POST" }).handler(() =>
  readAgentChats(),
);

export const readChat = createServerFn({ method: "POST" })
  .validator(sessionOf)
  .handler(({ data }) => readAgentChat(data));

export const sendToChat = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const session = isRecord(input) ? sessionOf(input.session) : "";
    const text = isRecord(input) ? input.text : undefined;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new Error("Type what you are looking for");
    }
    return { session, text };
  })
  .handler(({ data }) => sendToAgentChat(data.session, data.text));

export const downloadBook = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const md5 = isRecord(input) ? input.md5 : undefined;
    const out = isRecord(input) ? input.out : undefined;
    if (typeof md5 !== "string" || !/^[0-9a-f]{32}$/i.test(md5)) {
      throw new Error("This book has no downloadable file");
    }
    if (typeof out !== "string" || !/^books-web-[a-z0-9.-]+$/.test(out)) {
      throw new Error("Unexpected download file name");
    }
    return { md5, out };
  })
  .handler(({ data }) => engine().download(data.md5, data.out));
