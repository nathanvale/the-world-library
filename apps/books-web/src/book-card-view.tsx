import {
  type BookCard,
  bookFileRoute,
  isDownloadBook,
  readableSize,
  isReadableBook,
} from "./book-card";

function DownloadControl({ book }: { readonly book: BookCard }) {
  if (book.md5 === null) return <span>No downloadable file</span>;
  return <a href={bookFileRoute(book, "save")}>Download</a>;
}

function formatTile(book: BookCard) {
  return (
    <div className="flex size-[34px] shrink-0 items-center justify-center">
      {(book.format ?? "?").slice(0, 4)}
    </div>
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
    <li className="mb-3 flex items-start gap-[11px]" data-book-id={book.id}>
      {formatTile(book)}
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <div className="flex items-center gap-[7px]">
          <span className="truncate">{book.title}</span>
          <span className="shrink-0">{book.year ?? "year unknown"}</span>
        </div>
        <p className="truncate">{book.author}</p>
        <p className="flex flex-wrap gap-2">
          <span>{book.format ?? "format unknown"}</span>
          <span>{readableSize(book.sizeBytes)}</span>
        </p>
        <DownloadControl book={book} />
        {isDownloadBook(book) ? (
          <a
            href={bookFileRoute(book, "save")}
            className="hidden items-center gap-[7px] px-2.5 py-[5px] md:flex"
          >
            <span className="flex-1">View book</span>
            <span>&gt;</span>
          </a>
        ) : (
          <button
            type="button"
            className="hidden items-center gap-[7px] px-2.5 py-[5px] text-left md:flex"
            onClick={() => onOpen(book)}
          >
            <span className="flex-1">View book</span>
            <span>&gt;</span>
          </button>
        )}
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
        className="min-h-0 w-full flex-1"
      />
    );
  }
  return (
    <p className="px-2">
      {book.format === "epub"
        ? "EPUB books open in Apple Books. Tap Download, then Open in Books."
        : "This format cannot be read here. Download it instead."}
    </p>
  );
}

export function BookView({ book }: { readonly book: BookCard | undefined }) {
  if (book === undefined) {
    return (
      <div className="p-4">
        <p>Choose “View book” on a result to read it here.</p>
      </div>
    );
  }
  return (
    <article className="flex h-full flex-col gap-[5px] p-[5px]">
      <header className="flex h-8 shrink-0 items-center gap-2 px-2.5">
        <span className="flex-1 truncate">{book.title}</span>
        <span>{book.author}</span>
        <span>{book.year ?? "year unknown"}</span>
        <span>{readableSize(book.sizeBytes)}</span>
        <DownloadControl book={book} />
      </header>
      <BookReader book={book} />
    </article>
  );
}
