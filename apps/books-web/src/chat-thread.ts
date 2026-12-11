import type { BookFileLink, BookSearch } from "./book-card";

export type ChatMessage =
  | { readonly kind: "asked"; readonly id: string; readonly text: string }
  | { readonly kind: "said"; readonly id: string; readonly text: string }
  | { readonly kind: "books"; readonly id: string; readonly search: BookSearch }
  | { readonly kind: "file"; readonly id: string; readonly link: BookFileLink }
  | { readonly kind: "problem"; readonly id: string; readonly text: string };

export type Conversation = {
  readonly id: string;
  readonly session: string | null;
  readonly state: string;
  readonly waitingFor: string | null;
  readonly title: string;
  readonly messages: readonly ChatMessage[];
};

export function newConversation(id: string): Conversation {
  return {
    id,
    session: null,
    state: "new",
    waitingFor: null,
    title: "New chat",
    messages: [],
  };
}

export function withMessages(
  conversation: Conversation,
  messages: readonly ChatMessage[],
): Conversation {
  const firstAsked = messages.find((message) => message.kind === "asked");
  return {
    ...conversation,
    title: firstAsked ? firstAsked.text.slice(0, 60) : conversation.title,
    messages,
  };
}

export function conversationFrom(session: string, title: string): Conversation {
  return { ...newConversation(session), session, title, state: "saved" };
}
