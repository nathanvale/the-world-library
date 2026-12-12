import { useEffect, useRef, useState } from "react";
import {
  type readChat,
  readChats,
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
export function newId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${String(nextId)}`;
}

type ChatRead = {
  readonly conversations: readonly Conversation[];
  readonly active: Conversation;
  readonly add: (conversation: Conversation) => void;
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

const lastChatKey = "last-chat";

function useLastChat(
  active: Conversation,
  conversations: readonly Conversation[],
  chatsLoaded: boolean,
  choose: (conversationId: string) => void,
) {
  const wanted = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (wanted.current === undefined) {
      wanted.current = window.sessionStorage.getItem(lastChatKey);
    }
    if (wanted.current !== null) {
      if (!chatsLoaded) return;
      const session = wanted.current;
      wanted.current = null;
      const found = conversations.find(
        (conversation) => conversation.session === session,
      );
      if (found !== undefined && found.id !== active.id) {
        choose(found.id);
        return;
      }
    }
    if (active.session === null) window.sessionStorage.removeItem(lastChatKey);
    else window.sessionStorage.setItem(lastChatKey, active.session);
  }, [active.id, active.session, chatsLoaded, conversations]);
}

export function useChatRead(
  activeId: string,
  choose: (conversationId: string) => void,
): ChatRead {
  const [busy, setBusy] = useState(false);
  const [chatsLoaded, setChatsLoaded] = useState(() => remembered !== null);
  const [conversations, setConversations] = useState<readonly Conversation[]>(
    () => remembered ?? [newConversation("chat-0")],
  );
  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    conversations[0] ??
    newConversation("chat-0");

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

  useLastChat(active, conversations, chatsLoaded, choose);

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
    add: (conversation) => {
      setConversations((all) => [conversation, ...all]);
    },
    busy,
    chatsLoaded,
    working: busy || active.state === "working",
    search,
  };
}
