import type { Ref } from "react";
import type { BookCard } from "./book-card";
import type { Conversation } from "./chat-thread";

export const chatDrawerId = "chat-drawer";

type ConversationProps = {
  readonly conversations: readonly Conversation[];
  readonly activeId: string;
  readonly books: readonly BookCard[];
  readonly open: boolean;
  readonly modal: boolean;
  readonly inert: boolean;
  readonly loading: boolean;
  readonly newChatRef?: Ref<HTMLButtonElement>;
  readonly onNew: () => void;
  readonly onChoose: (conversation: Conversation) => void;
  readonly onOpenBook: (book: BookCard) => void;
};

function NewChatIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V12"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M17.6 3.9a1.9 1.9 0 0 1 2.7 2.7l-7.4 7.4-3.4.7.7-3.4 7.4-7.4Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function bookCount(count: number): string {
  return count === 1
    ? "1 book found in this chat"
    : `${String(count)} books found in this chat`;
}

const skeletonRows = ["first", "second", "third", "fourth"];

function ChatListSkeleton() {
  return (
    <ul
      className="side-list skeleton"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      {skeletonRows.map((row) => (
        <li key={row}>
          <button type="button" className="side-row">
            A saved chat
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ConversationView(props: ConversationProps) {
  return (
    <div
      id={chatDrawerId}
      className="side"
      data-open={props.open}
      inert={props.inert}
      role={props.modal ? "dialog" : undefined}
      aria-modal={props.modal ? true : undefined}
      aria-label={props.modal ? "Chats" : undefined}
    >
      <nav aria-label="Chats" className="side-nav">
        <div className="side-top">
          <span className="side-name">Books</span>
          <button
            ref={props.newChatRef}
            type="button"
            className="icon-button"
            aria-label="New chat"
            onClick={props.onNew}
          >
            <NewChatIcon />
          </button>
        </div>
        <h2 className="side-label" id="chats-label">
          Chats
        </h2>
        <ul className="side-list" aria-labelledby="chats-label">
          {props.conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                aria-current={
                  conversation.id === props.activeId ? "page" : undefined
                }
                className="side-row"
                onClick={() => props.onChoose(conversation)}
              >
                {conversation.title}
              </button>
            </li>
          ))}
        </ul>
        {props.loading ? <ChatListSkeleton /> : null}
        {props.books.length > 0 ? (
          <>
            <h2 className="side-label" id="chat-books-label">
              Books in this chat
            </h2>
            <ul className="side-list" aria-labelledby="chat-books-label">
              {props.books.map((book) => (
                <li key={book.id}>
                  <button
                    type="button"
                    className="side-row"
                    onClick={() => props.onOpenBook(book)}
                  >
                    {book.title}
                    <span className="side-row-soft">{book.author}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p className="side-note">{bookCount(props.books.length)}</p>
      </nav>
    </div>
  );
}
