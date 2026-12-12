import {
  type BookCard,
  bookFileRoute,
  readableSize,
  isReadableBook,
} from "./book-card";

function DownloadControl({ book }: { readonly book: BookCard }) {
  if (book.md5 === null) {
    return <p className="book-missing">No downloadable copy of this one.</p>;
  }
  return (
    <a className="pill pill-primary" href={bookFileRoute(book, "save")}>
      Download
    </a>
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

export function BookCardView({
  book,
  onOpen,
}: {
  readonly book: BookCard;
  readonly onOpen: (book: BookCard) => void;
}) {
  return (
    <li className="book" data-book-id={book.id}>
      <p className="book-meta">
        <span className="format">{book.format ?? "File"}</span>
        <span>{metaOf(book)}</span>
      </p>
      <h3 className="book-title">{book.title}</h3>
      <p className="book-author">{book.author}</p>
      <div className="book-actions">
        <DownloadControl book={book} />
        {isReadableBook(book) ? (
          <button
            type="button"
            className="pill pill-quiet"
            onClick={() => onOpen(book)}
          >
            Read here
          </button>
        ) : null}
      </div>
    </li>
  );
}

function BookReader({ book }: { readonly book: BookCard }) {
  if (isReadableBook(book)) {
    return (
      <iframe
        title={`Reading ${book.title}`}
        src={bookFileRoute(book, "read")}
      />
    );
  }
  return (
    <p className="pane-empty">
      {book.format === "epub"
        ? "EPUB books open in Apple Books. Tap Download, then choose Books."
        : "This format cannot be read here. Download it instead."}
    </p>
  );
}

export function BookView({
  book,
  onClose,
}: {
  readonly book: BookCard;
  readonly onClose: () => void;
}) {
  return (
    <aside className="pane" aria-label={`Book: ${book.title}`}>
      <header className="pane-top">
        <div className="pane-heading">
          <h2 className="pane-title">{book.title}</h2>
          <p className="pane-meta">
            {book.author} · {metaOf(book)}
          </p>
        </div>
        <DownloadControl book={book} />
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
    </aside>
  );
}
