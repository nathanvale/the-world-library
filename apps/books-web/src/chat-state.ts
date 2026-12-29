import { type Chat, newChat, readerFailure } from "./chat-thread";
import { type UnsentMessages, createUnsentMessages } from "./unsent-message";

export type ChatNote = Pick<Chat, "sending" | "failure">;

export const quietNote: ChatNote = { sending: null, failure: null };

export const newChatId = "chat-0";

type ChatStateRead = {
  readonly waiting: readonly Chat[];
  readonly shown: Chat;
  readonly notes: Readonly<Record<string, ChatNote>>;
  readonly busy: boolean;
};

export type ChatState = {
  readonly messages: UnsentMessages;
  readonly read: () => ChatStateRead;
  readonly subscribe: (listener: () => void) => () => void;
  readonly newId: (prefix: string) => string;
  readonly startedAs: (session: string) => string | undefined;
  readonly enterIndex: () => void;
  readonly leaveIndex: () => void;
  readonly startNew: () => void;
  readonly beginSend: () => boolean;
  readonly finishSend: () => void;
  readonly markSending: (attempt: {
    readonly chatId: string;
    readonly session: string | null;
    readonly sending: NonNullable<Chat["sending"]>;
    readonly title: string;
  }) => void;
  readonly markFailed: (attempt: {
    readonly chatId: string;
    readonly session: string | null;
    readonly error: unknown;
  }) => void;
  readonly promote: (attempt: {
    readonly chatId: string;
    readonly session: string;
    readonly sending: NonNullable<Chat["sending"]>;
  }) => void;
};

export function createChatState(): ChatState {
  const listeners = new Set<() => void>();
  const messages = createUnsentMessages(newChatId);
  let nextId = 0;
  const first = newChat(newChatId);
  let unsent: readonly Chat[] = [first];
  let shown: Chat = first;
  let notes: Readonly<Record<string, ChatNote>> = {};
  let busy = false;
  let onIndex = false;
  let snapshot: ChatStateRead = {
    waiting: unsent,
    shown,
    notes,
    busy,
  };

  function newId(prefix: string): string {
    nextId += 1;
    return `${prefix}-${String(nextId)}`;
  }

  function emit(): void {
    snapshot = {
      waiting: unsent.filter((chat) => chat.session === null),
      shown,
      notes,
      busy,
    };
    for (const listener of listeners) listener();
  }

  function nextWaitingChat(): Chat {
    return (
      unsent.find((chat) => chat.session === null) ?? newChat(newId("chat"))
    );
  }

  function updateUnsent(chatId: string, change: (entry: Chat) => Chat): void {
    const exists = unsent.some((entry) => entry.id === chatId);
    unsent = exists
      ? unsent.map((entry) => (entry.id === chatId ? change(entry) : entry))
      : [change(shown.id === chatId ? shown : newChat(chatId)), ...unsent];
    if (shown.id === chatId) {
      shown = unsent.find((entry) => entry.id === chatId) ?? shown;
    }
  }

  function enterIndex(): void {
    onIndex = true;
    if (shown.session !== null) {
      shown = nextWaitingChat();
      emit();
    }
  }

  function leaveIndex(): void {
    onIndex = false;
    if (shown.session !== null) {
      shown = nextWaitingChat();
      emit();
    }
  }

  function startNew(): void {
    const waiting = unsent.find((chat) => chat.session === null);
    if (waiting !== undefined) {
      if (shown.id === waiting.id) return;
      shown = waiting;
      emit();
      return;
    }
    const fresh = shown.session === null ? shown : newChat(newId("chat"));
    unsent = [fresh, ...unsent];
    shown = fresh;
    emit();
  }

  function beginSend(): boolean {
    if (busy) return false;
    busy = true;
    emit();
    return true;
  }

  function finishSend(): void {
    if (!busy) return;
    busy = false;
    emit();
  }

  function markSending(attempt: {
    readonly chatId: string;
    readonly session: string | null;
    readonly sending: NonNullable<Chat["sending"]>;
    readonly title: string;
  }): void {
    const { chatId, session, sending, title } = attempt;
    if (session === null) {
      updateUnsent(chatId, (entry) => ({
        ...entry,
        sending,
        failure: null,
        title,
      }));
    } else {
      notes = { ...notes, [session]: { sending, failure: null } };
    }
    emit();
  }

  function markFailed(attempt: {
    readonly chatId: string;
    readonly session: string | null;
    readonly error: unknown;
  }): void {
    const { chatId, session, error } = attempt;
    const failure = {
      kind: "problem" as const,
      id: newId("msg"),
      text: readerFailure(String(error)),
    };
    if (session === null) {
      updateUnsent(chatId, (entry) => ({
        ...entry,
        sending: null,
        failure,
        title: "New chat",
      }));
    } else {
      notes = { ...notes, [session]: { sending: null, failure } };
    }
    emit();
  }

  function promote(attempt: {
    readonly chatId: string;
    readonly session: string;
    readonly sending: NonNullable<Chat["sending"]>;
  }): void {
    const { chatId, session, sending } = attempt;
    notes = { ...notes, [session]: { sending, failure: null } };
    updateUnsent(chatId, (entry) => ({
      ...entry,
      ...quietNote,
      session,
    }));
    if (!onIndex && shown.id === chatId) {
      shown = nextWaitingChat();
    }
    emit();
  }

  return {
    messages,
    read: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    newId,
    startedAs: (session) => unsent.find((chat) => chat.session === session)?.id,
    enterIndex,
    leaveIndex,
    startNew,
    beginSend,
    finishSend,
    markSending,
    markFailed,
    promote,
  };
}
