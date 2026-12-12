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

export const streamChat = createServerFn({ method: "POST" })
  .validator(sessionOf)
  .handler(({ data }) => streamAgentChat(data, getRequest().signal));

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
