import type { Ref } from "react";
import type { BookCard } from "./book-card";
import type { Conversation } from "./chat-thread";
import type { ShelfBook } from "./reader-card";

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
  readonly shelf: readonly ShelfBook[];
  readonly onCard: () => void;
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

function shelfLink(book: ShelfBook): string {
  const name = encodeURIComponent(book.name);
  const read = book.format === "pdf" ? "&as=read" : "";
  return `/books/${book.md5}?name=${name}${read}`;
}

function ShelfList(props: { readonly shelf: readonly ShelfBook[] }) {
  if (props.shelf.length === 0) return null;
  return (
    <>
      <h2 className="side-label" id="shelf-label">
        Borrowed books
      </h2>
      <ul className="side-list" aria-labelledby="shelf-label">
        {props.shelf.map((book) => (
          <li key={book.md5}>
            <a className="side-row" href={shelfLink(book)}>
              {book.title}
              <span className="side-row-soft">{book.format.toUpperCase()}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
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
          <span className="side-name">Bestie Books</span>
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
        <button type="button" className="side-row" onClick={props.onCard}>
          What Bestie Books knows about me
        </button>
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
              Books in this chat ({props.books.length})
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
        <ShelfList shelf={props.shelf} />
        {props.books.length === 0 ? (
          <p className="side-note">No books found in this chat yet</p>
        ) : null}
      </nav>
    </div>
  );
}
