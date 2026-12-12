import { type FormEvent, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import type { BookCard } from "../book-card";
import { BookView } from "../book-card-view";
import { readChats, readChat, sendToChat, startChat } from "../book-server";
import {
  type ChatMessage,
  type Conversation,
  newConversation,
  conversationFrom,
  withMessages,
} from "../chat-thread";
import { ChatThreadView } from "../chat-thread-view";

export const Route = createFileRoute("/")({ component: BooksChat });

let nextId = 0;
function freshId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${String(nextId)}`;
}

function booksIn(conversation: Conversation): readonly BookCard[] {
  return conversation.messages.flatMap((message) =>
    message.kind === "books" ? message.search.books : [],
  );
}

function BooksChat() {
  const [conversations, setConversations] = useState<readonly Conversation[]>(
    () => [newConversation("chat-0")],
  );
  const [activeId, setActiveId] = useState("chat-0");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [openBook, setOpenBook] = useState<BookCard | undefined>(undefined);
  const [textSize, setTextSize] = useState<TextSize>("standard");

  useEffect(() => {
    setTextSize(savedTextSize());
  }, []);

  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    conversations[0] ??
    newConversation("chat-0");
  const activeBooks = booksIn(active);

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

  function append(conversationId: string, message: ChatMessage) {
    update(conversationId, (conversation) =>
      withMessages(conversation, [...conversation.messages, message]),
    );
  }

  useEffect(() => {
    let stopped = false;
    void readChats().then((saved) => {
      if (stopped) return;
      setConversations((all) => {
        const known = new Set(all.map((conversation) => conversation.session));
        return [
          ...all,
          ...saved
            .filter((chat) => !known.has(chat.session))
            .map((chat) => conversationFrom(chat.session, chat.title)),
        ];
      });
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
    const timer = setInterval(() => void refresh(activeSession), 1500);
    void refresh(activeSession);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [activeSession]);

  function startConversation() {
    const conversation = newConversation(freshId("chat"));
    setConversations((all) => [conversation, ...all]);
    setActiveId(conversation.id);
    setOpenBook(undefined);
    setSideOpen(false);
  }

  async function search(text: string) {
    const query = text.trim();
    if (query.length === 0 || busy) return;
    const conversationId = active.id;
    setBusy(true);
    append(conversationId, { kind: "asked", id: freshId("msg"), text: query });
    try {
      const session = active.session ?? (await startChat());
      update(conversationId, (conversation) => ({
        ...conversation,
        session,
      }));
      await sendToChat({ data: { session, text: query } });
    } catch (error) {
      append(conversationId, {
        kind: "problem",
        id: freshId("msg"),
        text: String(error),
      });
    } finally {
      setBusy(false);
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const text = draft;
    setDraft("");
    glide(() => void search(text));
  }

  function ask(text: string) {
    glide(() => void search(text));
  }

  function glide(change: () => void) {
    if (active.messages.length > 0 || !("startViewTransition" in document)) {
      change();
      return;
    }
    document.startViewTransition(() => {
      flushSync(change);
    });
  }

  function chooseSize(size: TextSize) {
    setTextSize(size);
    window.localStorage.setItem(textSizeKey, size);
  }

  return (
    <div className="reader" data-text-size={textSize}>
      <div
        className="scrim"
        data-open={sideOpen}
        aria-hidden="true"
        onClick={() => setSideOpen(false)}
      />
      <nav aria-label="Chats" className="side" data-open={sideOpen}>
        <div className="side-top">
          <span className="side-name">Books</span>
          <button
            type="button"
            className="icon-button"
            aria-label="New chat"
            onClick={startConversation}
          >
            <NewChatIcon />
          </button>
        </div>
        <p className="side-label">Chats</p>
        {conversations.map((conversation) => (
          <button
            key={conversation.id}
            type="button"
            aria-current={conversation.id === active.id}
            className="side-row"
            onClick={() => {
              setActiveId(conversation.id);
              setOpenBook(undefined);
              setSideOpen(false);
            }}
          >
            {conversation.title}
          </button>
        ))}
        {activeBooks.length > 0 ? (
          <>
            <p className="side-label">Books in this chat</p>
            {activeBooks.map((book) => (
              <button
                key={book.id}
                type="button"
                className="side-row"
                onClick={() => {
                  setOpenBook(book);
                  setSideOpen(false);
                }}
              >
                {book.title}
                <span className="side-row-soft">{book.author}</span>
              </button>
            ))}
          </>
        ) : null}
        <p className="side-note">
          {activeBooks.length === 1
            ? "1 book found in this chat"
            : `${String(activeBooks.length)} books found in this chat`}
        </p>
      </nav>

      <main className="main">
        <header className="top">
          <button
            type="button"
            className="icon-button only-narrow"
            aria-label="Chats"
            aria-expanded={sideOpen}
            onClick={() => setSideOpen((open) => !open)}
          >
            <SideIcon />
          </button>
          <h1 className="top-title">{active.title}</h1>
          <div className="text-size" role="group" aria-label="Text size">
            {textSizes.map((size) => (
              <button
                key={size.value}
                type="button"
                aria-label={size.label}
                aria-pressed={textSize === size.value}
                onClick={() => chooseSize(size.value)}
              >
                A
              </button>
            ))}
          </div>
        </header>
        <ChatThreadView
          conversation={active}
          busy={busy}
          draft={draft}
          onDraft={setDraft}
          onSend={send}
          onAsk={ask}
          onOpen={setOpenBook}
        />
      </main>

      {openBook === undefined ? null : (
        <BookView book={openBook} onClose={() => setOpenBook(undefined)} />
      )}
    </div>
  );
}

type TextSize = "standard" | "larger" | "largest";

const textSizeKey = "books-web.text-size";

const textSizes: readonly {
  readonly value: TextSize;
  readonly label: string;
}[] = [
  { value: "standard", label: "Standard text" },
  { value: "larger", label: "Larger text" },
  { value: "largest", label: "Largest text" },
];

function savedTextSize(): TextSize {
  const saved = window.localStorage.getItem(textSizeKey);
  return textSizes.find((size) => size.value === saved)?.value ?? "standard";
}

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

function SideIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="3.5"
        y="4.5"
        width="17"
        height="15"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path d="M9.5 4.5v15" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}
