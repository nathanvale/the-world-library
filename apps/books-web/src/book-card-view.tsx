import { useState } from "react";
import { type BookCard, downloadFileName, readableSize } from "./book-card";
import { downloadBook } from "./book-server";

type DownloadState =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "ready"; readonly fileUrl: string }
  | { readonly kind: "failed"; readonly reason: string };

export type BookDownloads = {
  readonly stateOf: (book: BookCard) => DownloadState;
  readonly start: (book: BookCard) => void;
};

const idle: DownloadState = { kind: "idle" };

export function useBookDownloads(): BookDownloads {
  const [states, setStates] = useState<ReadonlyMap<string, DownloadState>>(
    () => new Map(),
  );

  function record(id: string, state: DownloadState) {
    setStates((all) => new Map(all).set(id, state));
  }

  async function run(book: BookCard, md5: string) {
    record(book.id, { kind: "working" });
    try {
      const link = await downloadBook({
        data: { md5, out: downloadFileName(book) },
      });
      record(book.id, { kind: "ready", fileUrl: link.fileUrl });
    } catch (error) {
      record(book.id, { kind: "failed", reason: String(error) });
    }
  }

  return {
    stateOf: (book) => states.get(book.id) ?? idle,
    start: (book) => {
      const current = states.get(book.id)?.kind;
      if (book.md5 === null || current === "working" || current === "ready")
        return;
      void run(book, book.md5);
    },
  };
}

function DownloadControl({
  book,
  downloads,
}: {
  readonly book: BookCard;
  readonly downloads: BookDownloads;
}) {
  const state = downloads.stateOf(book);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {state.kind === "ready" ? (
        <a href={state.fileUrl} download>
          Save to this device
        </a>
      ) : (
        <button
          type="button"
          disabled={book.md5 === null || state.kind === "working"}
          onClick={() => downloads.start(book)}
        >
          {state.kind === "working" ? "Preparing file…" : "Download"}
        </button>
      )}
      {state.kind === "failed" ? <span>{state.reason}</span> : null}
    </div>
  );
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
  downloads,
  onOpen,
}: {
  readonly book: BookCard;
  readonly downloads: BookDownloads;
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
        <DownloadControl book={book} downloads={downloads} />
        <button
          type="button"
          className="hidden items-center gap-[7px] px-2.5 py-[5px] text-left md:flex"
          onClick={() => onOpen(book)}
        >
          <span className="flex-1">View book</span>
          <span>&gt;</span>
        </button>
      </div>
    </li>
  );
}

export function BookView({
  book,
  downloads,
}: {
  readonly book: BookCard | undefined;
  readonly downloads: BookDownloads;
}) {
  if (book === undefined) {
    return (
      <div className="p-4">
        <p>Choose “View book” on a result to see it here.</p>
      </div>
    );
  }
  return (
    <article className="flex flex-col gap-[5px] p-[5px]">
      <header className="flex h-8 items-center gap-2 px-2.5">
        <span className="flex-1 truncate">{book.title}</span>
        <span>{book.format ?? "format unknown"}</span>
      </header>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 px-2 py-1.5">
        <dt>Title</dt>
        <dd>{book.title}</dd>
        <dt>Author</dt>
        <dd>{book.author}</dd>
        <dt>Year</dt>
        <dd>{book.year ?? "unknown"}</dd>
        <dt>Format</dt>
        <dd>{book.format ?? "unknown"}</dd>
        <dt>Size</dt>
        <dd>{readableSize(book.sizeBytes)}</dd>
      </dl>
      <div className="px-2">
        <DownloadControl book={book} downloads={downloads} />
      </div>
    </article>
  );
}
