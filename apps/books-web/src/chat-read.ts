import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import {
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { sendToChat, startChat, streamChat } from "./book-server";
import { type ChatNote, type ChatState, quietNote } from "./chat-state";
import {
  type Chat,
  chatFrom,
  readerMessageCount,
  threadMessages,
  withMessages,
} from "./chat-thread";
import { serverRead } from "./server-read";
import type { OpenChat } from "./server-state";
import type { SendResult } from "./unsent-message";

type StreamedChat = OpenChat["chat"];

const reconnectMilliseconds = 1000;

async function followChat(
  session: string,
  signal: AbortSignal,
  show: (session: string, transcript: StreamedChat) => void,
): Promise<void> {
  while (!signal.aborted) {
    try {
      for await (const transcript of await streamChat({
        data: session,
        signal,
      })) {
        if (signal.aborted) return;
        show(session, transcript);
      }
    } catch {
      if (signal.aborted) return;
    }
    await new Promise((settle) => setTimeout(settle, reconnectMilliseconds));
  }
}

export type ChatRead = {
  readonly chats: readonly Chat[];
  readonly active: Chat;
  readonly chat: string;
  readonly enrichment: OpenChat["enrichment"];
  readonly startNew: () => void;
  readonly busy: boolean;
  readonly working: boolean;
  readonly search: (text: string) => Promise<SendResult>;
};

const toChatKey = "last-chat";

export function toChat(): string | null {
  return window.sessionStorage.getItem(toChatKey);
}

function useLastChat(active: Chat) {
  useEffect(() => {
    if (active.session === null) window.sessionStorage.removeItem(toChatKey);
    else window.sessionStorage.setItem(toChatKey, active.session);
  }, [active.session]);
}

function sessionChat(
  session: string,
  title: string | undefined,
  open: OpenChat | null | undefined,
  note: ChatNote,
): Chat {
  const saved = chatFrom(session, title ?? "Chat");
  const read =
    open == null
      ? saved
      : {
          ...withMessages(saved, open.chat.messages),
          state: open.chat.state,
          waitingFor: open.chat.waitingFor,
          step: open.chat.step,
        };
  return { ...read, ...note };
}

function useFollowChat(session: string | null) {
  const client = useQueryClient();
  useEffect(() => {
    if (session === null) return;
    let stop = new AbortController();
    const follow = () => {
      stop = new AbortController();
      void followChat(session, stop.signal, (streamed, transcript) =>
        serverRead.streamed(client, streamed, transcript),
      );
    };
    const pause = () => {
      stop.abort();
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) follow();
    };
    follow();
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", resume);
    return () => {
      stop.abort();
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", resume);
    };
  }, [session]);
}

function useIndexPresence(place: string | null, state: ChatState) {
  useLayoutEffect(() => {
    if (place !== null) return;
    state.enterIndex();
    return () => {
      state.leaveIndex();
    };
  }, [place, state]);
}

function useChatSearch(active: Chat, state: ChatState) {
  const client = useQueryClient();

  async function ensureSession(attempt: {
    readonly chatId: string;
    readonly current: string | null;
    readonly sending: NonNullable<Chat["sending"]>;
    readonly title: string;
  }): Promise<string> {
    if (attempt.current !== null) return attempt.current;
    const started = await startChat();
    serverRead.started(client, started, attempt.title);
    state.promote({
      chatId: attempt.chatId,
      session: started,
      sending: attempt.sending,
    });
    return started;
  }

  async function search(text: string): Promise<SendResult> {
    if (state.read().busy) return "busy";
    const query = text.trim();
    if (query.length === 0) return "failed";
    if (!state.beginSend()) return "busy";
    const chatId = active.id;
    const title = query.slice(0, 60);
    const sending = {
      id: state.newId("msg"),
      text: query,
      after: readerMessageCount(active.messages),
    };
    let session = active.session;
    state.markSending({ chatId, session, sending, title });
    try {
      session = await ensureSession({
        chatId,
        current: session,
        sending,
        title,
      });
      await sendToChat({ data: { session, text: query } });
      serverRead.sent(client, session, sending.after);
      return "sent";
    } catch (error) {
      state.markFailed({ chatId, session, error });
      return "failed";
    } finally {
      state.finishSend();
    }
  }

  return search;
}

function waitingChats(
  place: string | null,
  shown: Chat,
  waiting: readonly Chat[],
): readonly Chat[] {
  if (place !== null || shown.session !== null) return waiting;
  return waiting.some((entry) => entry.id === shown.id)
    ? waiting
    : [shown, ...waiting];
}

export function useChatRead(place: string | null, state: ChatState): ChatRead {
  const snapshot = useSyncExternalStore(
    state.subscribe,
    state.read,
    state.read,
  );
  const { data: saved } = useSuspenseQuery(serverRead.chats);
  const activeSession = place ?? snapshot.shown.session;
  const [read] = useSuspenseQueries({
    queries: (activeSession === null ? [] : [activeSession]).map((session) =>
      serverRead.chat(session),
    ),
  });
  const open = read?.data;
  const active =
    activeSession === null
      ? snapshot.shown
      : sessionChat(
          activeSession,
          saved.find((chat) => chat.session === activeSession)?.title,
          open,
          snapshot.notes[activeSession] ?? quietNote,
        );
  const waiting = waitingChats(place, snapshot.shown, snapshot.waiting);
  const chats = [
    ...waiting,
    ...saved.map((chat) =>
      chat.session === activeSession
        ? active
        : chatFrom(chat.session, chat.title),
    ),
  ];

  const chat =
    activeSession === null
      ? snapshot.shown.id
      : (state.startedAs(activeSession) ?? activeSession);

  useIndexPresence(place, state);
  useLastChat(active);
  useFollowChat(activeSession);

  const search = useChatSearch(active, state);

  return {
    chats,
    active: { ...active, messages: threadMessages(active) },
    chat,
    enrichment: open?.enrichment ?? [],
    startNew: state.startNew,
    busy: snapshot.busy,
    working: snapshot.busy || active.state === "working",
    search,
  };
}
