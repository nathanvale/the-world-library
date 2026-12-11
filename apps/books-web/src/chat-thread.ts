import type { BookSearch } from "./book-card";

export type ChatMessage =
  | { readonly kind: "asked"; readonly id: string; readonly text: string }
  | { readonly kind: "books"; readonly id: string; readonly search: BookSearch }
  | { readonly kind: "problem"; readonly id: string; readonly text: string };

export type Conversation = {
  readonly id: string;
  readonly title: string;
  readonly messages: readonly ChatMessage[];
};

export function newConversation(id: string): Conversation {
  return { id, title: "New chat", messages: [] };
}

export function withMessage(
  conversation: Conversation,
  message: ChatMessage,
): Conversation {
  const title =
    conversation.messages.length === 0 && message.kind === "asked"
      ? message.text.slice(0, 60)
      : conversation.title;
  return {
    ...conversation,
    title,
    messages: [...conversation.messages, message],
  };
}
