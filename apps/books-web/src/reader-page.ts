import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import type { ReaderCard } from "./reader-card";
import type { ReaderPage } from "./reader-state.server";
import {
  answerFirstQuestions,
  discardReaderCard,
  closeReaderNote,
  saveReaderCard,
} from "./reader-server";
import { serverRead } from "./server-read";

export type ReaderPageState = {
  readonly page: ReaderPage;
  readonly save: (card: ReaderCard) => Promise<void>;
  readonly clear: () => Promise<void>;
  readonly answer: (card: ReaderCard | null) => Promise<void>;
  readonly closeNote: () => Promise<void>;
};

export function useReaderPage(): ReaderPageState {
  const client = useQueryClient();
  const { data: page } = useSuspenseQuery(serverRead.readerPage);

  async function saved(answer: Promise<ReaderPage>) {
    serverRead.readerPageSaved(client, await answer);
  }

  return {
    page,
    save: (card) => saved(saveReaderCard({ data: card })),
    clear: () => saved(discardReaderCard()),
    answer: (card) => saved(answerFirstQuestions({ data: { card } })),
    closeNote: () => saved(closeReaderNote()),
  };
}
