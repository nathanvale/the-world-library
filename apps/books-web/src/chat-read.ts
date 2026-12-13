import { useEffect, useState } from "react";
import {
  type readChat,
  readChatPage,
  readChats,
  readOpenChat,
  sendToChat,
  startChat,
  streamChat,
} from "./book-server";
import {
  type Chat,
  chatFrom,
  newChat,
  readerMessageCount,
  readerFailure,
  threadMessages,
  withMessages,
} from "./chat-thread";
import { isReaderPageRead } from "./reader-page";

const reconnectMilliseconds = 1000;

type StreamedChat = Awaited<ReturnType<typeof readChat>>;

function withChat(chat: Chat, transcript: StreamedChat): Chat {
  const messages =
    transcript.messages.length > 0 ? transcript.messages : chat.messages;
  return {
    ...withMessages(chat, messages),
    state: transcript.state,
    waitingFor: transcript.waitingFor,
    step: transcript.step,
  };
}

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

type ChatRead = {
  readonly chats: readonly Chat[];
  readonly active: Chat;
  readonly startNew: () => void;
  readonly busy: boolean;
  readonly chatsLoaded: boolean;
  readonly working: boolean;
  readonly search: (text: string) => Promise<boolean>;
};

function withSaved(
  all: readonly Chat[],
  saved: readonly { readonly session: string; readonly title: string }[],
): readonly Chat[] {
  const known = new Set(all.map((chat) => chat.session));
  return [
    ...all,
    ...saved
      .filter((summary) => !known.has(summary.session))
      .map((summary) => chatFrom(summary.session, summary.title)),
  ];
}

let remembered: readonly Chat[] | null = null;

type ChatPage = Awaited<ReturnType<typeof readChatPage>>;
type OpenChat = NonNullable<Awaited<ReturnType<typeof readOpenChat>>>;

const onServer = typeof window === "undefined";

export function readChatPageOnce(): Promise<ChatPage> | null {
  if (!onServer && remembered !== null && isReaderPageRead()) return null;
  return readChatPage();
}

function isRead(chat: Chat): boolean {
  return (
    chat.messages.length > 0 ||
    chat.sending !== null ||
    chat.state === "working"
  );
}

export function readOpenChatOnce(
  session: string,
): Promise<OpenChat | null> | null {
  const known = remembered?.find((chat) => chat.session === session);
  if (!onServer && known !== undefined && isRead(known)) return null;
  return readOpenChat({ data: session });
}

function chatsOf(page: ChatPage | null): readonly Chat[] {
  const all = [newChat(newChatId)];
  return page === null ? all : withSaved(all, page.chats);
}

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

function shownFor(
  chats: readonly Chat[],
  place: string | null,
  newId: string,
): Chat {
  const found = chats.find((chat) =>
    place === null ? chat.id === newId : chat.session === place,
  );
  if (found !== undefined) return found;
  return place === null ? newChat(newId) : chatFrom(place, "Chat");
}

function withOpen(chat: Chat, open: OpenChat | null) {
  return open !== null && open.session === chat.session && !isRead(chat)
    ? withChat(chat, open.chat)
    : chat;
}

function upsert(all: readonly Chat[], shown: Chat): readonly Chat[] {
  const at = all.findIndex((chat) => chat.id === shown.id);
  if (at === -1) return [shown, ...all];
  if (all[at] === shown) return all;
  return all.map((chat, index) => (index === at ? shown : chat));
}

export function useChatRead(
  place: string | null,
  page: ChatPage | null,
  open: OpenChat | null,
): ChatRead {
  const [busy, setBusy] = useState(false);
  const [loadedAtStart] = useState(() => remembered !== null || page !== null);
  const [chatsLoaded, setChatsLoaded] = useState(loadedAtStart);
  const [chats, setChats] = useState<readonly Chat[]>(
    () => remembered ?? chatsOf(page),
  );
  const [shownNewId, setShownNewId] = useState(newChatId);
  const active = withOpen(shownFor(chats, place, shownNewId), open);

  useEffect(() => {
    setChats((all) =>
      upsert(all, withOpen(shownFor(all, place, shownNewId), open)),
    );
  }, [place, shownNewId, open]);

  useEffect(() => {
    remembered = chats;
  }, [chats]);

  function update(chatId: string, change: (chat: Chat) => Chat) {
    setChats((all) =>
      all.map((chat) => (chat.id === chatId ? change(chat) : chat)),
    );
  }

  useEffect(() => {
    if (loadedAtStart) return;
    let stopped = false;
    void readChats()
      .then((saved) => {
        if (!stopped) setChats((all) => withSaved(all, saved));
      })
      .finally(() => {
        if (!stopped) setChatsLoaded(true);
      });
    return () => {
      stopped = true;
    };
  }, []);

  useLastChat(active);

  const activeSession = active.session;
  useEffect(() => {
    if (activeSession === null) return;
    const stop = new AbortController();
    function show(session: string, transcript: StreamedChat) {
      setChats((all) =>
        all.map((chat) =>
          chat.session === session ? withChat(chat, transcript) : chat,
        ),
      );
    }
    void followChat(activeSession, stop.signal, show);
    return () => {
      stop.abort();
    };
  }, [activeSession]);

  async function search(text: string): Promise<boolean> {
    const query = text.trim();
    if (query.length === 0 || busy) return true;
    const chatId = active.id;
    const sending = {
      id: newId("msg"),
      text: query,
      after: readerMessageCount(active.messages),
    };
    setBusy(true);
    update(chatId, (chat) => ({
      ...chat,
      sending,
      failure: null,
      title: chat.messages.length === 0 ? query.slice(0, 60) : chat.title,
    }));
    try {
      const session = active.session ?? (await startChat());
      update(chatId, (chat) => ({ ...chat, session }));
      await sendToChat({ data: { session, text: query } });
      update(chatId, (chat) => ({
        ...chat,
        state: "working",
      }));
      return true;
    } catch (error) {
      update(chatId, (chat) => ({
        ...chat,
        sending: null,
        title: chat.messages.length === 0 ? "New chat" : chat.title,
        failure: {
          kind: "problem",
          id: newId("msg"),
          text: readerFailure(String(error)),
        },
      }));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    chats,
    active: { ...active, messages: threadMessages(active) },
    startNew: () => {
      const unsent = chats.find((chat) => chat.session === null);
      if (unsent !== undefined) {
        setShownNewId(unsent.id);
        return;
      }
      const fresh = newChat(newId("chat"));
      setChats((all) => [fresh, ...all]);
      setShownNewId(fresh.id);
    },
    busy,
    chatsLoaded,
    working: busy || active.state === "working",
    search,
  };
}
