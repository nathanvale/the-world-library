import { useEffect, useState } from "react";
import type { ReaderCard } from "./reader-card";
import type { ReaderPage } from "./reader-state.server";
import {
  answerFirstQuestions,
  discardReaderCard,
  closeReaderNote,
  readReader,
  saveReaderCard,
} from "./reader-server";

export type ReaderPageState = {
  readonly page: ReaderPage | null;
  readonly save: (card: ReaderCard) => Promise<void>;
  readonly clear: () => Promise<void>;
  readonly answer: (card: ReaderCard | null) => Promise<void>;
  readonly closeNote: () => Promise<void>;
};

let remembered: ReaderPage | null = null;

export function isReaderPageRead(): boolean {
  return remembered !== null;
}

export function useReaderPage(first: ReaderPage | null): ReaderPageState {
  const [page, setPage] = useState<ReaderPage | null>(
    () => remembered ?? first,
  );

  useEffect(() => {
    remembered = page;
  }, [page]);

  useEffect(() => {
    if (page !== null) return;
    let live = true;
    void readReader().then((loaded) => {
      if (live) setPage(loaded);
    });
    return () => {
      live = false;
    };
  }, []);

  return {
    page,
    save: async (card) => setPage(await saveReaderCard({ data: card })),
    clear: async () => setPage(await discardReaderCard()),
    answer: async (card) =>
      setPage(await answerFirstQuestions({ data: { card } })),
    closeNote: async () => setPage(await closeReaderNote()),
  };
}
