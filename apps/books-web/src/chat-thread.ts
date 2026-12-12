import { filterBooks, filterAnnouncement, startFilter } from "./book-filter";
import { bookWorks } from "./book-work";
import type { BookFileLink, BookSearch } from "./book-card";

export type ChatMessage =
  | {
      readonly kind: "asked";
      readonly id: string;
      readonly text: string;
      readonly sending?: boolean;
    }
  | { readonly kind: "said"; readonly id: string; readonly text: string }
  | { readonly kind: "books"; readonly id: string; readonly search: BookSearch }
  | { readonly kind: "file"; readonly id: string; readonly link: BookFileLink }
  | { readonly kind: "problem"; readonly id: string; readonly text: string };

type ProblemMessage = Extract<ChatMessage, { readonly kind: "problem" }>;

type Sending = {
  readonly id: string;
  readonly text: string;
  readonly after: number;
};

export type Conversation = {
  readonly id: string;
  readonly session: string | null;
  readonly state: string;
  readonly waitingFor: string | null;
  readonly step: string | null;
  readonly title: string;
  readonly messages: readonly ChatMessage[];
  readonly sending: Sending | null;
  readonly failure: ProblemMessage | null;
};

export function newConversation(id: string): Conversation {
  return {
    id,
    session: null,
    state: "new",
    waitingFor: null,
    step: null,
    title: "New chat",
    messages: [],
    sending: null,
    failure: null,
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

const spokenLimit = 300;

function spokenText(text: string): string {
  const plain = text.replaceAll("*", "").replace(/\s+/g, " ").trim();
  return plain.length > spokenLimit
    ? `${plain.slice(0, spokenLimit).trimEnd()}…`
    : plain;
}

function spokenMessage(message: ChatMessage): string {
  if (message.kind === "said") return spokenText(message.text);
  if (message.kind === "problem")
    return spokenText(readerFailure(message.text));
  if (message.kind === "file") return "The book is ready to save.";
  if (message.kind === "books") {
    const { books, query } = message.search;
    const filter = startFilter(books);
    const count = bookWorks(filterBooks(books, filter)).length;
    return count === 0
      ? `No books found for ${query}.`
      : filterAnnouncement(count, filter);
  }
  return "";
}

export function readerFailure(text: string): string {
  return text.replace(/^(Error:\s*)+/, "");
}

export function announcementFor(messages: readonly ChatMessage[]): string {
  return messages
    .map(spokenMessage)
    .filter((words) => words.length > 0)
    .join(" ");
}

export function newMessagesFrom(
  seen: ReadonlySet<string>,
  messages: readonly ChatMessage[],
): readonly ChatMessage[] {
  return messages.filter((message) => !seen.has(message.id));
}

export function readerMessageCount(messages: readonly ChatMessage[]): number {
  return messages.filter((message) => message.kind === "asked").length;
}

function triedAgain(messages: readonly ChatMessage[], index: number): boolean {
  const message = messages[index];
  if (message?.kind !== "books" || message.search.books.length > 0) {
    return false;
  }
  const next = messages
    .slice(index + 1)
    .find((later) => later.kind === "asked" || later.kind === "books");
  return next?.kind === "books";
}

export function threadMessages(conversation: Conversation): ChatMessage[] {
  const shown = conversation.messages.filter(
    (_, index) => !triedAgain(conversation.messages, index),
  );
  const { sending, failure } = conversation;
  if (
    sending !== null &&
    readerMessageCount(conversation.messages) <= sending.after
  ) {
    shown.push({
      kind: "asked",
      id: sending.id,
      text: sending.text,
      sending: true,
    });
  }
  if (failure !== null) shown.push(failure);
  return shown;
}
