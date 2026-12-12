import { useEffect, useState } from "react";
import { readChat, readChats, sendToChat, startChat } from "./book-server";
import {
  type ChatMessage,
  type Conversation,
  conversationFrom,
  newConversation,
  readerFailure,
  withMessages,
} from "./chat-thread";

const refreshMilliseconds = 1500;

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
    let stopped = false;
    async function refresh(session: string) {
      const chat = await readChat({ data: session });
      if (stopped) return;
      setConversations((all) =>
        all.map((conversation) =>
          conversation.session === session
            ? {
                ...withMessages(
                  conversation,
                  chat.messages.length > 0
                    ? chat.messages
                    : conversation.messages,
                ),
                state: chat.state,
                waitingFor: chat.waitingFor,
              }
            : conversation,
        ),
      );
    }
    const timer = setInterval(
      () => void refresh(activeSession),
      refreshMilliseconds,
    );
    void refresh(activeSession);
    return () => {
      stopped = true;
      clearInterval(timer);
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
