import { type FormEvent, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BookCardView } from "../book-card-view";
import { searchBooks } from "../book-server";
import {
  type ChatMessage,
  type Conversation,
  newConversation,
  withMessage,
} from "../chat-thread";

export const Route = createFileRoute("/")({ component: BooksChat });

let nextId = 0;
function freshId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${String(nextId)}`;
}

function BooksChat() {
  const [conversations, setConversations] = useState<readonly Conversation[]>(
    () => [newConversation("chat-0")],
  );
  const [activeId, setActiveId] = useState("chat-0");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);

  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    conversations[0];

  function append(conversationId: string, message: ChatMessage) {
    setConversations((all) =>
      all.map((conversation) =>
        conversation.id === conversationId
          ? withMessage(conversation, message)
          : conversation,
      ),
    );
  }

  function startConversation() {
    const conversation = newConversation(freshId("chat"));
    setConversations((all) => [conversation, ...all]);
    setActiveId(conversation.id);
    setSideOpen(false);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (text.length === 0 || busy || active === undefined) return;
    const conversationId = active.id;
    setDraft("");
    setBusy(true);
    append(conversationId, { kind: "asked", id: freshId("msg"), text });
    try {
      const search = await searchBooks({ data: text });
      append(conversationId, { kind: "books", id: freshId("msg"), search });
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

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center gap-2 p-2">
        <button
          type="button"
          className="md:hidden"
          aria-expanded={sideOpen}
          onClick={() => setSideOpen((open) => !open)}
        >
          Chats
        </button>
        <h1 className="flex-1">Books</h1>
        <button type="button" onClick={startConversation}>
          New chat
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Conversations"
          className={`${sideOpen ? "flex" : "hidden"} w-64 shrink-0 flex-col gap-1 overflow-y-auto p-2 md:flex`}
        >
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              aria-current={conversation.id === active?.id}
              className="truncate text-left"
              onClick={() => {
                setActiveId(conversation.id);
                setSideOpen(false);
              }}
            >
              {conversation.title}
            </button>
          ))}
        </nav>

        <main className="flex min-w-0 flex-1 flex-col">
          <section
            aria-label="Conversation"
            className="flex flex-1 flex-col gap-4 overflow-y-auto p-4"
          >
            {active?.messages.length === 0 ? (
              <p>Ask for a book by title, author or topic.</p>
            ) : null}
            {active?.messages.map((message) => (
              <ThreadMessage key={message.id} message={message} />
            ))}
            {busy ? <p>Searching the library…</p> : null}
          </section>

          <form className="flex shrink-0 gap-2 p-2" onSubmit={send}>
            <label className="sr-only" htmlFor="message-box">
              Message
            </label>
            <input
              id="message-box"
              className="min-w-0 flex-1"
              placeholder="Find a book…"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" disabled={busy}>
              Send
            </button>
          </form>
        </main>
      </div>
    </div>
  );
}

function ThreadMessage({ message }: { readonly message: ChatMessage }) {
  if (message.kind === "asked") {
    return <p className="self-end">{message.text}</p>;
  }
  if (message.kind === "problem") {
    return <p role="alert">{message.text}</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <p>
        {message.search.total === 0
          ? `No books found for “${message.search.query}”.`
          : `Found ${message.search.total.toLocaleString("en-AU")} matches. Here are the first ${String(message.search.books.length)}.`}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {message.search.books.map((book) => (
          <BookCardView key={book.id} book={book} />
        ))}
      </ul>
    </div>
  );
}
