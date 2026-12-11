import { type FormEvent, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { BookCard } from "../book-card";
import { BookView, useBookDownloads } from "../book-card-view";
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
  const downloads = useBookDownloads();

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
    void search(text);
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-[39px] shrink-0 items-center gap-[18px] px-[18px]">
        <button
          type="button"
          className="md:hidden"
          aria-expanded={sideOpen}
          onClick={() => setSideOpen((open) => !open)}
        >
          Chats
        </button>
        <h1>books / household chat</h1>
        <div className="hidden flex-1 md:block" />
        <p className="hidden h-[27px] w-[540px] items-center px-3 lg:flex">
          Search the library from the message box
        </p>
        <div className="flex-1" />
        <div className="flex size-[25px] items-center justify-center">M</div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Conversations"
          className={`${sideOpen ? "flex" : "hidden"} w-[210px] shrink-0 flex-col overflow-hidden md:flex`}
        >
          <div className="flex h-16 shrink-0 items-center justify-between px-5">
            <span>Books</span>
            <button
              type="button"
              aria-label="New chat"
              onClick={startConversation}
            >
              +
            </button>
          </div>
          <div className="mt-[18px] flex items-center gap-2.5 px-5">
            <span>All chats</span>
            <span className="flex-1" />
            <span>{conversations.length}</span>
          </div>
          <p className="mt-[23px] mb-2 px-5">CHATS</p>
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              aria-current={conversation.id === active.id}
              className="mx-2.5 flex h-[33px] items-center gap-[9px] px-2.5 text-left"
              onClick={() => {
                setActiveId(conversation.id);
                setOpenBook(undefined);
                setSideOpen(false);
              }}
            >
              <span>#</span>
              <span className="flex-1 truncate">{conversation.title}</span>
            </button>
          ))}
          <p className="mt-[23px] mb-2 px-5">BOOKS IN THIS CHAT</p>
          <div className="flex min-h-0 flex-col overflow-hidden">
            {activeBooks.map((book) => (
              <button
                key={book.id}
                type="button"
                className="mx-2.5 flex h-[39px] shrink-0 flex-col justify-center px-2.5 text-left"
                onClick={() => setOpenBook(book)}
              >
                <span className="w-full truncate">{book.title}</span>
                <span className="w-full truncate">{book.author}</span>
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <p className="flex h-12 shrink-0 items-center px-5">
            {activeBooks.length} books found
          </p>
        </nav>

        <ChatThreadView
          conversation={active}
          busy={busy}
          draft={draft}
          downloads={downloads}
          onDraft={setDraft}
          onSend={send}
          onOpen={setOpenBook}
        />

        <aside
          aria-label="Book"
          className="hidden min-w-0 flex-1 flex-col md:flex"
        >
          <header className="flex h-[65px] shrink-0 items-center gap-2.5 px-[18px]">
            <h2>Book</h2>
            <span className="truncate">{openBook?.title ?? ""}</span>
            <span className="flex-1" />
            <span>Live catalog</span>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <BookView book={openBook} downloads={downloads} />
          </div>
        </aside>
      </div>
    </div>
  );
}
