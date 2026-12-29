import { type QueryClient, queryOptions } from "@tanstack/react-query";
import type { readBook, readOpenChat } from "./book-server";
import { type ChatMessage, readerMessageCount } from "./chat-thread";
import type { ReaderPage } from "./reader-state.server";

export type OpenChat = NonNullable<Awaited<ReturnType<typeof readOpenChat>>>;
export type BookPage = NonNullable<Awaited<ReturnType<typeof readBook>>>;
type StreamedChat = OpenChat["chat"];

type ChatSummary = { readonly session: string; readonly title: string };

export type ServerReads = {
  readonly chats: (signal: AbortSignal) => Promise<readonly ChatSummary[]>;
  readonly openChat: (
    session: string,
    signal: AbortSignal,
  ) => Promise<OpenChat | null>;
  readonly readerPage: (signal: AbortSignal) => Promise<ReaderPage>;
  readonly bookPage: (
    md5: string,
    signal: AbortSignal,
  ) => Promise<BookPage | null>;
};

const keptUntilChanged = Number.POSITIVE_INFINITY;

function titleOf(messages: readonly ChatMessage[]): string | null {
  const asked = messages.find((message) => message.kind === "asked");
  return asked === undefined ? null : asked.text.slice(0, 60);
}

function withTitle(
  chats: readonly ChatSummary[],
  session: string,
  title: string | null,
): readonly ChatSummary[] {
  if (title === null) return chats;
  const known = chats.find((chat) => chat.session === session);
  if (known === undefined) return [{ session, title }, ...chats];
  if (known.title === title) return chats;
  return chats.map((chat) => (chat === known ? { session, title } : chat));
}

function withStreamed(open: OpenChat, streamed: StreamedChat): OpenChat {
  const messages =
    streamed.messages.length > 0 ? streamed.messages : open.chat.messages;
  return { ...open, chat: { ...streamed, messages } };
}

function startedChat(session: string): OpenChat {
  return {
    session,
    chat: { state: "starting", waitingFor: null, step: null, messages: [] },
    enrichment: [],
  };
}

export function serverState(reads: ServerReads) {
  const chats = queryOptions({
    queryKey: ["chats"],
    queryFn: ({ signal }) => reads.chats(signal),
    staleTime: keptUntilChanged,
    refetchOnWindowFocus: "always",
  });
  const chat = (session: string) =>
    queryOptions({
      queryKey: ["chat", session],
      queryFn: ({ signal }) => reads.openChat(session, signal),
      staleTime: keptUntilChanged,
    });
  const bookPage = (md5: string) =>
    queryOptions({
      queryKey: ["book-page", md5],
      queryFn: ({ signal }) => reads.bookPage(md5, signal),
      staleTime: (query) =>
        query.state.data?.enrichment == null ? 0 : keptUntilChanged,
    });
  const readerPage = queryOptions({
    queryKey: ["reader-page"],
    queryFn: ({ signal }) => reads.readerPage(signal),
    staleTime: keptUntilChanged,
  });

  function listed(client: QueryClient, session: string, title: string | null) {
    client.setQueryData(chats.queryKey, (all) =>
      all === undefined ? all : withTitle(all, session, title),
    );
  }

  return {
    chats,
    chat,
    readerPage,
    bookPage,
    started: (client: QueryClient, session: string, title: string) => {
      client.setQueryData(chat(session).queryKey, startedChat(session));
      listed(client, session, title);
    },
    streamed: (
      client: QueryClient,
      session: string,
      streamed: StreamedChat,
    ) => {
      const open = client.setQueryData(chat(session).queryKey, (known) =>
        known == null ? known : withStreamed(known, streamed),
      );
      if (open != null) listed(client, session, titleOf(open.chat.messages));
    },
    sent: (client: QueryClient, session: string, after: number) => {
      client.setQueryData(chat(session).queryKey, (known) =>
        known == null || readerMessageCount(known.chat.messages) > after
          ? known
          : { ...known, chat: { ...known.chat, state: "working" as const } },
      );
    },
    readerPageSaved: (client: QueryClient, page: ReaderPage) => {
      client.setQueryData(readerPage.queryKey, page);
    },
  };
}
