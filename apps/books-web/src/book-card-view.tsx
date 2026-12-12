import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type BookFetchState,
  createBookFetch,
  fetchWords,
  readerView,
} from "./book-fetch";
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
  readonly emphasis?: "primary" | "quiet";
}) {
  const { md5, route } = props;
  const { state, fetches } = useBookFetch(md5);
  const words = fetchWords(state, props.plain);
  const slow = state.kind === "waiting" && state.slow;
  return (
    <>
      <a
        className={`pill pill-${props.emphasis ?? "primary"} fetch`}
        href={route}
        data-state={state.kind}
        data-saved={state.kind === "done" && state.saved}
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
  return (
    <ReaderPane
      book={book}
      route={route}
      state={state}
      onAgain={() => {
        fetches.start({ md5, route, save: false });
      }}
    />
  );
}

function ReaderPane(props: {
  readonly book: BookCard;
  readonly route: string;
  readonly state: BookFetchState;
  readonly onAgain: () => void;
}) {
  const { route } = props;
  const [drawn, setDrawn] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    setListening(true);
  }, []);
  const phase = readerView(props.state, drawn === route);
  return (
    <>
      {phase.frame ? (
        <iframe
          title={`Reading ${props.book.title}`}
          src={route}
          data-drawn={drawn === route}
          onLoad={() => {
            setDrawn(route);
          }}
        />
      ) : null}
      <p className="sr-only" role="status">
        {listening ? phase.spoken : ""}
      </p>
      {phase.kind === "loading" ? (
        <div className="pane-loading" aria-hidden="true">
          <span className="spinner spinner-large" />
          <p>Loading this book…</p>
          <p className="pane-loading-note">{phase.note}</p>
        </div>
      ) : null}
      {phase.kind === "failed" ? (
        <div className="pane-loading">
          <p aria-hidden="true">{phase.spoken}</p>
          <button
            type="button"
            className="pill pill-quiet"
            onClick={props.onAgain}
          >
            Try again
          </button>
        </div>
      ) : null}
    </>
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
          <div className="pane-actions">
            <DownloadControl
              md5={book.md5}
              route={bookFileRoute(book, "save")}
              plain="Download"
              named={book.title}
            />
          </div>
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
