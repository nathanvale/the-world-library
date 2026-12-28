import { useEffect, useRef, useState } from "react";
import {
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { sendToChat, startChat, streamChat } from "./book-server";
import {
  type Chat,
  chatFrom,
  newChat,
  readerMessageCount,
  readerFailure,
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

let nextId = 0;
function newId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${String(nextId)}`;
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

type ChatNote = Pick<Chat, "sending" | "failure">;

const quiet: ChatNote = { sending: null, failure: null };

const newChatId = "chat-0";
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

function useUnsentChats() {
  const [unsent, setUnsent] = useState<readonly Chat[]>(() => [
    newChat(newChatId),
  ]);
  const [shownId, setShownId] = useState(newChatId);
  const shown = unsent.find((chat) => chat.id === shownId) ?? newChat(shownId);

  function change(chatId: string, next: (chat: Chat) => Chat) {
    setUnsent((all) =>
      all.map((chat) => (chat.id === chatId ? next(chat) : chat)),
    );
  }

  function startNew() {
    const waiting = unsent.find((chat) => chat.session === null);
    if (waiting !== undefined) {
      setShownId(waiting.id);
      return;
    }
    const fresh = newChat(newId("chat"));
    setUnsent((all) => [fresh, ...all]);
    setShownId(fresh.id);
  }

  function startedAs(session: string): string | undefined {
    return unsent.find((chat) => chat.session === session)?.id;
  }

  return {
    waiting: unsent.filter((chat) => chat.session === null),
    shown,
    startedAs,
    change,
    startNew,
  };
}

type UnsentChats = ReturnType<typeof useUnsentChats>;

function useChatSearch(
  active: Chat,
  unsent: UnsentChats,
  note: (session: string, next: ChatNote) => void,
) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  function markSending(
    chatId: string,
    session: string | null,
    sending: NonNullable<Chat["sending"]>,
    title: string,
  ): void {
    if (session === null) {
      unsent.change(chatId, (entry) => ({
        ...entry,
        sending,
        failure: null,
        title,
      }));
    } else {
      note(session, { sending, failure: null });
    }
  }

  function markFailed(
    chatId: string,
    session: string | null,
    error: unknown,
  ): void {
    const failure = {
      kind: "problem" as const,
      id: newId("msg"),
      text: readerFailure(String(error)),
    };
    if (session === null) {
      unsent.change(chatId, (entry) => ({
        ...entry,
        sending: null,
        failure,
        title: "New chat",
      }));
    } else {
      note(session, { sending: null, failure });
    }
  }

  async function ensureSession(
    chatId: string,
    current: string | null,
    sending: NonNullable<Chat["sending"]>,
    title: string,
  ): Promise<string> {
    if (current !== null) return current;
    const started = await startChat();
    serverRead.started(client, started, title);
    note(started, { sending, failure: null });
    unsent.change(chatId, (entry) => ({
      ...entry,
      ...quiet,
      session: started,
    }));
    return started;
  }

  async function search(text: string): Promise<SendResult> {
    if (busy || inFlight.current) return "busy";
    const query = text.trim();
    if (query.length === 0) return "failed";
    const chatId = active.id;
    const title = query.slice(0, 60);
    const sending = {
      id: newId("msg"),
      text: query,
      after: readerMessageCount(active.messages),
    };
    inFlight.current = true;
    setBusy(true);
    let session = active.session;
    markSending(chatId, session, sending, title);
    try {
      session = await ensureSession(chatId, session, sending, title);
      await sendToChat({ data: { session, text: query } });
      serverRead.sent(client, session);
      return "sent";
    } catch (error) {
      markFailed(chatId, session, error);
      return "failed";
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, search };
}

export function useChatRead(place: string | null): ChatRead {
  const [notes, setNotes] = useState<Readonly<Record<string, ChatNote>>>({});
  const unsent = useUnsentChats();
  const { data: saved } = useSuspenseQuery(serverRead.chats);
  const activeSession = place ?? unsent.shown.session;
  const [read] = useSuspenseQueries({
    queries: (activeSession === null ? [] : [activeSession]).map((session) =>
      serverRead.chat(session),
    ),
  });
  const open = read?.data;
  const active =
    activeSession === null
      ? unsent.shown
      : sessionChat(
          activeSession,
          saved.find((chat) => chat.session === activeSession)?.title,
          open,
          notes[activeSession] ?? quiet,
        );
  const chats = [
    ...unsent.waiting,
    ...saved.map((chat) =>
      chat.session === activeSession
        ? active
        : chatFrom(chat.session, chat.title),
    ),
  ];

  const chat =
    activeSession === null
      ? unsent.shown.id
      : (unsent.startedAs(activeSession) ?? activeSession);

  useLastChat(active);
  useFollowChat(activeSession);

  function note(session: string, next: ChatNote) {
    setNotes((all) => ({ ...all, [session]: next }));
  }

  const { busy, search } = useChatSearch(active, unsent, note);

  return {
    chats,
    active: { ...active, messages: threadMessages(active) },
    chat,
    enrichment: open?.enrichment ?? [],
    startNew: unsent.startNew,
    busy,
    working: busy || active.state === "working",
    search,
  };
}
