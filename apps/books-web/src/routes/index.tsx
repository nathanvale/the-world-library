import { type FormEvent, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import type { BookCard } from "../book-card";
import { BookView, bookTitleId } from "../book-card-view";
import { newId, useChatRead } from "../chat-read";
import { type Conversation, newConversation } from "../chat-thread";
import { ChatTitleView, chatTitleId, useTextSize } from "../chat-title-view";
import { ChatThreadView } from "../chat-thread-view";
import { ConversationView } from "../conversation-view";
import {
  focusById,
  focusSend,
  useAnnouncement,
  useBookView,
  useDrawer,
  useEscape,
  useNarrow,
} from "../reader-focus";

import { startFilter } from "../book-filter";
import {
  type ThreadFilter,
  workBooks,
  useBookFilter,
} from "../book-filter-view";
export const Route = createFileRoute("/")({ component: BooksChat });

function booksIn(
  conversation: Conversation,
  filtering: ThreadFilter,
): readonly BookCard[] {
  return conversation.messages.flatMap((message) => {
    if (message.kind !== "books") return [];
    const { books } = message.search;
    return workBooks(
      books,
      message.id === filtering.id ? filtering.filter : startFilter(books),
    );
  });
}

type Opened = ReturnType<typeof useBookView<BookCard>>;

function useReaderEscape(opened: Opened, drawer: ReturnType<typeof useDrawer>) {
  useEscape(opened.book !== undefined || drawer.modal, () => {
    if (opened.book === undefined) drawer.close();
    else opened.close();
  });
}

function OpenBookView(props: { readonly opened: Opened }) {
  const { book, modal, close } = props.opened;
  if (book === undefined) return null;
  return <BookView book={book} modal={modal} onClose={close} />;
}

function landingFor(conversation: Conversation): string {
  return conversation.session === null ? messageBoxId : chatTitleId;
}

function BooksChat() {
  const [activeId, setActiveId] = useState("chat-0");
  const [draft, setDraft] = useState("");
  const [textSize, chooseSize] = useTextSize();
  const { conversations, active, add, busy, chatsLoaded, working, search } =
    useChatRead(activeId);
  const narrow = useNarrow();
  const drawer = useDrawer(narrow);
  const opened = useBookView<BookCard>(narrow, bookTitleId, chatTitleId);
  const filtering = useBookFilter(active.messages);
  const announcement = useAnnouncement(active, working, filtering.spoken);
  const empty = active.messages.length === 0;

  useEffect(() => {
    document.title = `${active.title} · Bestie Books`;
  }, [active.title]);

  useReaderEscape(opened, drawer);

  function goTo(conversationId: string, focusAfter: string) {
    flushSync(() => {
      setActiveId(conversationId);
      opened.hide();
      drawer.hide();
    });
    focusById(focusAfter);
  }

  function startConversation() {
    const conversation = newConversation(newId("chat"));
    flushSync(() => {
      add(conversation);
    });
    goTo(conversation.id, messageBoxId);
  }

  function chooseConversation(conversation: Conversation) {
    goTo(conversation.id, landingFor(conversation));
  }

  function openBookFrom(book: BookCard) {
    opened.show(book, drawer.hide);
  }

  async function retry(text: string) {
    const sent = await search(text);
    if (!sent) setDraft((now) => (now.length === 0 ? text : now));
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const text = draft;
    setDraft("");
    focusSend(empty, () => void retry(text), messageBoxId);
  }

  function ask(text: string) {
    focusSend(empty, () => void retry(text), chatTitleId);
  }

  return (
    <div className="reader" data-text-size={textSize}>
      <a className="skip" href={`#${messageBoxId}`}>
        Skip to the message box
      </a>
      <div
        className="scrim"
        data-open={drawer.open}
        aria-hidden="true"
        onClick={drawer.close}
      />
      <ConversationView
        conversations={conversations}
        activeId={active.id}
        books={booksIn(active, filtering)}
        open={drawer.open}
        modal={drawer.modal}
        inert={opened.modal || drawer.hidden}
        loading={!chatsLoaded}
        newChatRef={drawer.newChatRef}
        onNew={startConversation}
        onChoose={chooseConversation}
        onOpenBook={openBookFrom}
      />

      <main className="main" inert={drawer.modal || opened.modal}>
        <ChatTitleView
          title={active.title}
          sideOpen={drawer.open}
          chatsRef={drawer.chatsRef}
          textSize={textSize}
          onChats={drawer.toggle}
          onTextSize={chooseSize}
        />
        <ChatThreadView
          conversation={active}
          busy={busy}
          draft={draft}
          onDraft={setDraft}
          onSend={send}
          onAsk={ask}
          onOpen={openBookFrom}
          filtering={filtering}
          onFilter={filtering.press}
        />
      </main>

      <OpenBookView opened={opened} />
      <p className="sr-only" role="status">
        {announcement}
      </p>
    </div>
  );
}

const messageBoxId = "message-box";
