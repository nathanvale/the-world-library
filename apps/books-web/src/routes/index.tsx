import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import type { BookCard } from "../book-card";
import { BookView, bookTitleId } from "../book-card-view";
import { WithEnrichment } from "../book-enrichment-view";
import { newId, readChatPageOnce, useChatRead } from "../chat-read";
import { type Conversation, newConversation } from "../chat-thread";
import { ChatTitleView, chatTitleId, useTextSize } from "../chat-title-view";
import { ChatThreadView } from "../chat-thread-view";
import { ConversationView } from "../conversation-view";
import { emptyCard, ideasFor } from "../reader-card";
import {
  FirstQuestionsView,
  ReaderCardDialog,
  ReaderNoteView,
} from "../reader-card-view";
import { type ReaderPageState, useReaderPage } from "../reader-page";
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
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { chat?: string } =>
    typeof search.chat === "string" && search.chat.length <= 64
      ? { chat: search.chat }
      : {},
  loaderDeps: ({ search }) => ({ chat: search.chat ?? null }),
  loader: ({ deps }) => readChatPageOnce(deps.chat),
  component: BooksChat,
});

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

function introFor(reader: ReaderPageState): ReactNode {
  const { page } = reader;
  if (page === null) return null;
  if (page.note !== null) {
    return (
      <ReaderNoteView
        note={page.note}
        onClose={() => void reader.closeNote()}
      />
    );
  }
  if (page.once.firstQuestions !== "waiting") return null;
  return (
    <FirstQuestionsView
      name={page.name}
      onAnswer={(card) => void reader.answer(card)}
    />
  );
}

function greetingFor(reader: ReaderPageState): string {
  const name = reader.page?.name;
  return name === undefined
    ? "What would you like to read?"
    : `Hi ${name}, what would you like to read?`;
}

function cardOf(reader: ReaderPageState) {
  return reader.page?.card ?? emptyCard;
}

function shelfOf(reader: ReaderPageState) {
  return reader.page?.shelf ?? [];
}

function ReaderCardFor(props: {
  readonly reader: ReaderPageState;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const { reader, open, onClose } = props;
  return (
    <ReaderCardDialog
      open={open}
      card={cardOf(reader)}
      notes={reader.page?.notes ?? ""}
      onSave={(card) => {
        void reader.save(card);
        onClose();
      }}
      onClear={() => void reader.clear()}
      onClose={onClose}
    />
  );
}

function landingFor(conversation: Conversation): string {
  return conversation.session === null ? messageBoxId : chatTitleId;
}

function useChatInAddress(session: string | null) {
  const { chat } = Route.useSearch();
  const navigate = Route.useNavigate();
  useEffect(() => {
    if ((session ?? undefined) === chat) return;
    void navigate({
      search: session === null ? {} : { chat: session },
      replace: true,
      resetScroll: false,
    });
  }, [session]);
}

function useOpenChat() {
  const { chat } = Route.useSearch();
  const page = Route.useLoaderData();
  const [activeId, setActiveId] = useState(chat ?? "chat-0");
  const read = useChatRead(activeId, page);
  useChatInAddress(read.active.session);
  const [enrichment] = useState(() => new Map(page?.enrichment ?? []));
  return {
    ...read,
    firstReader: page?.reader ?? null,
    enrichment,
    setActiveId,
  };
}

function BooksChat() {
  const {
    conversations,
    active,
    add,
    busy,
    chatsLoaded,
    working,
    search,
    firstReader,
    enrichment,
    setActiveId,
  } = useOpenChat();
  const [draft, setDraft] = useState("");
  const [textSize, chooseSize] = useTextSize();
  const narrow = useNarrow();
  const drawer = useDrawer(narrow);
  const opened = useBookView<BookCard>(narrow, bookTitleId, chatTitleId);
  const filtering = useBookFilter(active.messages);
  const announcement = useAnnouncement(active, working, filtering.spoken);
  const empty = active.messages.length === 0;
  const reader = useReaderPage(firstReader);
  const [cardOpen, setCardOpen] = useState(false);

  useEffect(() => {
    document.title = `${active.title} · Bestie Books`;
  }, [active.title]);

  useReaderEscape(opened, drawer);

  function openCard() {
    drawer.hide();
    setCardOpen(true);
  }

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
    <WithEnrichment enrichment={enrichment}>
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
          shelf={shelfOf(reader)}
          onCard={openCard}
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
            greeting={greetingFor(reader)}
            ideas={ideasFor(cardOf(reader))}
            intro={introFor(reader)}
          />
        </main>

        <OpenBookView opened={opened} />
        <ReaderCardFor
          reader={reader}
          open={cardOpen}
          onClose={() => setCardOpen(false)}
        />
        <p className="sr-only" role="status">
          {announcement}
        </p>
      </div>
    </WithEnrichment>
  );
}

const messageBoxId = "message-box";
