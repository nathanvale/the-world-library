import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { getCookie, getRequest } from "@tanstack/react-start/server";
import { textSizeKey, textSizeOf } from "./chat-title-view";
import { isRecord } from "./book-card";
import {
  discardCard,
  readReaderPage,
  saveCard,
  saveOnce,
} from "./reader-state.server";
import { requestReader, readerFailure } from "./reader.server";
import type { Reader } from "./reader-assertion";

export const getReader = createServerOnlyFn(async (): Promise<Reader> => {
  const reader = await requestReader(getRequest());
  if (reader === null) throw new Error(readerFailure);
  return reader;
});

export const readReader = createServerFn({ method: "POST" }).handler(async () =>
  readReaderPage(await getReader()),
);

export const saveReaderCard = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    const reader = await getReader();
    await saveCard(reader, data);
    return readReaderPage(reader);
  });

export const discardReaderCard = createServerFn({ method: "POST" }).handler(
  async () => {
    const reader = await getReader();
    await discardCard(reader);
    return readReaderPage(reader);
  },
);

export const answerFirstQuestions = createServerFn({ method: "POST" })
  .validator((input: unknown) => (isRecord(input) ? input.card : null))
  .handler(async ({ data }) => {
    const reader = await getReader();
    if (data === null) {
      await saveOnce(reader, { firstQuestions: "skipped" });
    } else {
      await saveCard(reader, data);
      await saveOnce(reader, { firstQuestions: "answered" });
    }
    return readReaderPage(reader);
  });

export const closeReaderNote = createServerFn({ method: "POST" }).handler(
  async () => {
    const reader = await getReader();
    await saveOnce(reader, { noteSeen: true });
    return readReaderPage(reader);
  },
);

export const readTextSize = createServerFn({ method: "GET" }).handler(() =>
  textSizeOf(getCookie(textSizeKey)),
);
