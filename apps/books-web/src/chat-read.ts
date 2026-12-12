import { useEffect, useState } from "react";
import {
  type readChat,
  readChats,
  sendToChat,
  startChat,
  streamChat,
} from "./book-server";
import {
  type ChatMessage,
  type Conversation,
  conversationFrom,
  newConversation,
  readerFailure,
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
  readonly working: boolean;
  readonly search: (text: string) => Promise<void>;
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

export function useChatRead(activeId: string): ChatRead {
  const [busy, setBusy] = useState(false);
  const [conversations, setConversations] = useState<readonly Conversation[]>(
    () => [newConversation("chat-0")],
  );
  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    conversations[0] ??
    newConversation("chat-0");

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
    void readChats().then((saved) => {
      if (!stopped) setConversations((all) => withSaved(all, saved));
    });
    return () => {
      stopped = true;
    };
  }, []);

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

  function append(conversationId: string, message: ChatMessage) {
    update(conversationId, (conversation) =>
      withMessages(conversation, [...conversation.messages, message]),
    );
  }

  async function search(text: string) {
    const query = text.trim();
    if (query.length === 0 || busy) return;
    const conversationId = active.id;
    setBusy(true);
    append(conversationId, { kind: "asked", id: newId("msg"), text: query });
    try {
      const session = active.session ?? (await startChat());
      update(conversationId, (conversation) => ({ ...conversation, session }));
      await sendToChat({ data: { session, text: query } });
      update(conversationId, (conversation) => ({
        ...conversation,
        state: "working",
      }));
    } catch (error) {
      append(conversationId, {
        kind: "problem",
        id: newId("msg"),
        text: readerFailure(String(error)),
      });
    } finally {
      setBusy(false);
    }
  }

  return {
    conversations,
    active,
    add: (conversation) => {
      setConversations((all) => [conversation, ...all]);
    },
    busy,
    working: busy || active.state === "working",
    search,
  };
}
