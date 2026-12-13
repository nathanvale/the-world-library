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
  type Conversation,
  conversationFrom,
  newConversation,
  readerMessageCount,
  readerFailure,
  threadMessages,
  withMessages,
} from "./chat-thread";
import { isReaderPageRead } from "./reader-page";

const reconnectMilliseconds = 1000;

type StreamedChat = Awaited<ReturnType<typeof readChat>>;

function withChat(
  conversation: Conversation,
  chat: StreamedChat,
): Conversation {
  const messages =
    chat.messages.length > 0 ? chat.messages : conversation.messages;
  return {
    ...withMessages(conversation, messages),
    state: chat.state,
    waitingFor: chat.waitingFor,
    step: chat.step,
  };
}

async function followChat(
  session: string,
  signal: AbortSignal,
  show: (session: string, chat: StreamedChat) => void,
): Promise<void> {
  while (!signal.aborted) {
    try {
      for await (const chat of await streamChat({ data: session, signal })) {
        if (signal.aborted) return;
        show(session, chat);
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
  readonly conversations: readonly Conversation[];
  readonly active: Conversation;
  readonly startNew: () => void;
  readonly busy: boolean;
  readonly chatsLoaded: boolean;
  readonly working: boolean;
  readonly search: (text: string) => Promise<boolean>;
};

function withSaved(
  all: readonly Conversation[],
  saved: readonly { readonly session: string; readonly title: string }[],
): readonly Conversation[] {
  const known = new Set(all.map((conversation) => conversation.session));
  return [
    ...all,
    ...saved
      .filter((chat) => !known.has(chat.session))
      .map((chat) => conversationFrom(chat.session, chat.title)),
  ];
}

let remembered: readonly Conversation[] | null = null;

type ChatPage = Awaited<ReturnType<typeof readChatPage>>;
type OpenChat = NonNullable<Awaited<ReturnType<typeof readOpenChat>>>;

const onServer = typeof window === "undefined";

export function readChatPageOnce(): Promise<ChatPage> | null {
  if (!onServer && remembered !== null && isReaderPageRead()) return null;
  return readChatPage();
}

function isRead(conversation: Conversation): boolean {
  return (
    conversation.messages.length > 0 ||
    conversation.sending !== null ||
    conversation.state === "working"
  );
}

export function readOpenChatOnce(
  session: string,
): Promise<OpenChat | null> | null {
  const known = remembered?.find(
    (conversation) => conversation.session === session,
  );
  if (!onServer && known !== undefined && isRead(known)) return null;
  return readOpenChat({ data: session });
}

function conversationsOf(page: ChatPage | null): readonly Conversation[] {
  const all = [newConversation(newChatId)];
  return page === null ? all : withSaved(all, page.chats);
}

const newChatId = "chat-0";
const toChatKey = "last-chat";

export function toChat(): string | null {
  return window.sessionStorage.getItem(toChatKey);
}

function useLastChat(active: Conversation) {
  useEffect(() => {
    if (active.session === null) window.sessionStorage.removeItem(toChatKey);
    else window.sessionStorage.setItem(toChatKey, active.session);
  }, [active.session]);
}

function shownFor(
  conversations: readonly Conversation[],
  place: string | null,
  newId: string,
): Conversation {
  const found = conversations.find((conversation) =>
    place === null ? conversation.id === newId : conversation.session === place,
  );
  if (found !== undefined) return found;
  return place === null
    ? newConversation(newId)
    : conversationFrom(place, "Chat");
}

function withOpen(conversation: Conversation, open: OpenChat | null) {
  return open !== null &&
    open.session === conversation.session &&
    !isRead(conversation)
    ? withChat(conversation, open.chat)
    : conversation;
}

function upsert(
  all: readonly Conversation[],
  shown: Conversation,
): readonly Conversation[] {
  const at = all.findIndex((conversation) => conversation.id === shown.id);
  if (at === -1) return [shown, ...all];
  if (all[at] === shown) return all;
  return all.map((conversation, index) =>
    index === at ? shown : conversation,
  );
}

export function useChatRead(
  place: string | null,
  page: ChatPage | null,
  open: OpenChat | null,
): ChatRead {
  const [busy, setBusy] = useState(false);
  const [loadedAtStart] = useState(() => remembered !== null || page !== null);
  const [chatsLoaded, setChatsLoaded] = useState(loadedAtStart);
  const [conversations, setConversations] = useState<readonly Conversation[]>(
    () => remembered ?? conversationsOf(page),
  );
  const [shownNewId, setShownNewId] = useState(newChatId);
  const active = withOpen(shownFor(conversations, place, shownNewId), open);

  useEffect(() => {
    setConversations((all) =>
      upsert(all, withOpen(shownFor(all, place, shownNewId), open)),
    );
  }, [place, shownNewId, open]);

  useEffect(() => {
    remembered = conversations;
  }, [conversations]);

  function update(
    conversationId: string,
    change: (conversation: Conversation) => Conversation,
  ) {
    setConversations((all) =>
      all.map((conversation) =>
        conversation.id === conversationId
          ? change(conversation)
          : conversation,
      ),
    );
  }

  useEffect(() => {
    if (loadedAtStart) return;
    let stopped = false;
    void readChats()
      .then((saved) => {
        if (!stopped) setConversations((all) => withSaved(all, saved));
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
    function show(session: string, chat: StreamedChat) {
      setConversations((all) =>
        all.map((conversation) =>
          conversation.session === session
            ? withChat(conversation, chat)
            : conversation,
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
    const conversationId = active.id;
    const sending = {
      id: newId("msg"),
      text: query,
      after: readerMessageCount(active.messages),
    };
    setBusy(true);
    update(conversationId, (conversation) => ({
      ...conversation,
      sending,
      failure: null,
      title:
        conversation.messages.length === 0
          ? query.slice(0, 60)
          : conversation.title,
    }));
    try {
      const session = active.session ?? (await startChat());
      update(conversationId, (conversation) => ({ ...conversation, session }));
      await sendToChat({ data: { session, text: query } });
      update(conversationId, (conversation) => ({
        ...conversation,
        state: "working",
      }));
      return true;
    } catch (error) {
      update(conversationId, (conversation) => ({
        ...conversation,
        sending: null,
        title:
          conversation.messages.length === 0 ? "New chat" : conversation.title,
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
    conversations,
    active: { ...active, messages: threadMessages(active) },
    startNew: () => {
      const unsent = conversations.find(
        (conversation) => conversation.session === null,
      );
      if (unsent !== undefined) {
        setShownNewId(unsent.id);
        return;
      }
      const fresh = newConversation(newId("chat"));
      setConversations((all) => [fresh, ...all]);
      setShownNewId(fresh.id);
    },
    busy,
    chatsLoaded,
    working: busy || active.state === "working",
    search,
  };
}
