import { useEffect, useSyncExternalStore } from "react";
import { type BookFetchState, createBookFetch, fetchWords } from "./book-fetch";
import {
  type BookCard,
  bookFileRoute,
  readableSize,
  isReadableBook,
} from "./book-card";

export const bookTitleId = "book-title";

let pageFetches: ReturnType<typeof createBookFetch> | undefined;

function bookFetches() {
  pageFetches ??= createBookFetch({
    fetch: (route, signal) => fetch(route, { signal }),
    later: (run, ms) => {
      const timer = window.setTimeout(run, ms);
      return () => {
        window.clearTimeout(timer);
      };
    },
    save: (route) => {
      window.location.assign(route);
    },
  });
  return pageFetches;
}

const idleFetch: BookFetchState = { kind: "idle" };

function useBookFetch(md5: string) {
  const fetches = bookFetches();
  const state = useSyncExternalStore(
    fetches.subscribe,
    () => fetches.stateOf(md5),
    () => idleFetch,
  );
  return { state, fetches };
}

export function DownloadControl(props: {
  readonly md5: string;
  readonly route: string;
  readonly plain: string;
  readonly named: string;
}) {
  const { md5, route } = props;
  const { state, fetches } = useBookFetch(md5);
  const words = fetchWords(state, props.plain);
  const slow = state.kind === "waiting" && state.slow;
  return (
    <>
      <a
        className="pill pill-primary fetch"
        href={route}
        data-state={state.kind}
        aria-busy={words.busy}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          fetches.start({ md5, route, save: true });
        }}
      >
        {words.busy ? <span className="spinner" aria-hidden="true" /> : null}
        {words.label}
        <span className="sr-only"> {props.named}</span>
      </a>
      {slow ? (
        <button
          type="button"
          className="pill pill-quiet"
          onClick={() => {
            fetches.cancel(md5);
          }}
        >
          Cancel<span className="sr-only"> fetching {props.named}</span>
        </button>
      ) : null}
      <p className="fetch-note" role="status" data-state={state.kind}>
        {words.note}
      </p>
    </>
  );
}

function CloseIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.5 6.5l11 11M17.5 6.5l-11 11"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

function metaOf(book: BookCard): string {
  return [book.year ?? "Year unknown", readableSize(book.sizeBytes)].join(
    " · ",
  );
}

function BookReader({ book }: { readonly book: BookCard }) {
  const md5 = book.md5 ?? "";
  const route = bookFileRoute(book, "read");
  const readable = isReadableBook(book);
  const { state, fetches } = useBookFetch(md5);
  useEffect(() => {
    if (readable) bookFetches().start({ md5, route, save: false });
  }, [readable, md5, route]);
  if (!readable) {
    return (
      <p className="pane-empty">
        {book.format === "epub"
          ? "EPUB books open in Apple Books. Tap Download, then choose Books."
          : "This format cannot be read here. Download it instead."}
      </p>
    );
  }
  if (state.kind === "done") {
    return <iframe title={`Reading ${book.title}`} src={route} />;
  }
  if (state.kind === "failed") {
    return (
      <div className="pane-empty" role="status">
        <p>{state.message}</p>
        <button
          type="button"
          className="pill pill-quiet"
          onClick={() => {
            fetches.start({ md5, route, save: false });
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  return (
    <p className="pane-empty" role="status">
      <span className="spinner" aria-hidden="true" />
      {state.kind === "waiting" && state.slow
        ? "Still fetching this book. Large books can take a little longer."
        : "Fetching this book from the library…"}
    </p>
  );
}

export function BookView({
  book,
  modal,
  onClose,
}: {
  readonly book: BookCard;
  readonly modal: boolean;
  readonly onClose: () => void;
}) {
  return (
    <section
      className="pane"
      role={modal ? "dialog" : "region"}
      aria-modal={modal ? true : undefined}
      aria-labelledby={bookTitleId}
    >
      <header className="pane-top">
        <div className="pane-heading">
          <h2 className="pane-title" id={bookTitleId} tabIndex={-1}>
            {book.title}
          </h2>
          <p className="pane-meta">
            {book.author} · {metaOf(book)}
          </p>
        </div>
        {book.md5 === null ? null : (
          <DownloadControl
            md5={book.md5}
            route={bookFileRoute(book, "save")}
            plain="Download"
            named={book.title}
          />
        )}
        <button
          type="button"
          className="icon-button"
          aria-label="Close book"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      <div className="pane-body">
        <BookReader book={book} />
      </div>
    </section>
  );
}
