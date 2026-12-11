import type { FormEvent } from "react";
import type { BookCard } from "./book-card";
import { type BookDownloads, BookCardView } from "./book-card-view";
import type { ChatMessage, Conversation } from "./chat-thread";

type ThreadProps = {
  readonly conversation: Conversation;
  readonly busy: boolean;
  readonly draft: string;
  readonly downloads: BookDownloads;
  readonly onDraft: (text: string) => void;
  readonly onSend: (event: FormEvent) => void;
  readonly onOpen: (book: BookCard) => void;
};

function ThreadMessage({
  message,
  downloads,
  onOpen,
}: {
  readonly message: ChatMessage;
  readonly downloads: BookDownloads;
  readonly onOpen: (book: BookCard) => void;
}) {
  if (message.kind === "asked") {
    return <p className="mb-3 self-end">{message.text}</p>;
  }
  if (message.kind === "said") {
    return <p className="mb-3 whitespace-pre-wrap">{message.text}</p>;
  }
  if (message.kind === "file") {
    return (
      <p className="mb-3">
        <a href={message.link.fileUrl} download>
          Save the downloaded book to this device
        </a>
      </p>
    );
  }
  if (message.kind === "problem") {
    return (
      <p className="mb-3" role="alert">
        {message.text}
      </p>
    );
  }
  const { search } = message;
  return (
    <div className="mb-3 flex flex-col gap-2">
      <p>
        {search.total === 0
          ? `No books found for “${search.query}”.`
          : `Found ${search.total.toLocaleString("en-AU")} matches. Here are the first ${String(search.books.length)}.`}
      </p>
      <ul className="flex flex-col">
        {search.books.map((book) => (
          <BookCardView
            key={book.id}
            book={book}
            downloads={downloads}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </div>
  );
}

export function ChatThreadView(props: ThreadProps) {
  const { conversation } = props;
  return (
    <section
      aria-label="Conversation"
      className="flex min-w-0 flex-1 flex-col overflow-hidden md:w-[440px] md:flex-none"
    >
      <header className="flex h-[65px] shrink-0 flex-col justify-center gap-[3px] px-[22px]">
        <div className="flex items-center gap-3">
          <h2 className="truncate"># {conversation.title}</h2>
          <span className="flex-1" />
          <span className="shrink-0">
            {conversation.messages.length} messages
          </span>
        </div>
        <p>A place to find books together</p>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[22px] pt-[18px]">
        <div className="flex size-10 items-center justify-center">#</div>
        <p className="mt-[13px]">{conversation.title}</p>
        <p className="mt-[5px]">Ask for a book by title, author or topic.</p>
        <div className="mt-4 mb-4 flex items-center gap-2.5">
          <div className="h-px flex-1" />
          <span>RESULTS</span>
          <div className="h-px flex-1" />
        </div>
        {conversation.messages.map((message) => (
          <ThreadMessage
            key={message.id}
            message={message}
            downloads={props.downloads}
            onOpen={props.onOpen}
          />
        ))}
        {props.busy || conversation.state === "working" ? (
          <p className="mb-3">The librarian is working…</p>
        ) : null}
        {conversation.waitingFor !== null ? (
          <p className="mb-3" role="alert">
            The librarian is waiting for Nathan: {conversation.waitingFor}
          </p>
        ) : null}
      </div>

      <form
        className="mx-5 mb-5 flex shrink-0 flex-col gap-4 p-3"
        onSubmit={props.onSend}
      >
        <label className="sr-only" htmlFor="message-box">
          Message
        </label>
        <input
          id="message-box"
          className="min-w-0"
          placeholder={`Message #${conversation.title}`}
          value={props.draft}
          onChange={(event) => props.onDraft(event.target.value)}
        />
        <div className="flex items-center gap-4">
          <span className="flex-1" />
          <button
            type="submit"
            className="px-[9px] py-0.5"
            disabled={props.busy}
          >
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
