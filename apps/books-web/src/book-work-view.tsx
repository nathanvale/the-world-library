import { DownloadControl } from "./book-card-view";
import { useEffect, useRef, useState } from "react";
import {
  type BookCard,
  type BookSearch,
  bookFileRoute,
  isReadableBook,
  readableSize,
} from "./book-card";
import {
  type BookFilter,
  filterBooks,
  filterAnnouncement,
} from "./book-filter";
import { type BookWork, bookWorks, coverRoute, coverTint } from "./book-work";

type Open = (book: BookCard) => void;

function metaOf(book: BookCard): string {
  return [book.year ?? "Year unknown", readableSize(book.sizeBytes)].join(
    " · ",
  );
}

function CoverView({ work }: { readonly work: BookWork }) {
  const picture = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const route = coverRoute(work);

  useEffect(() => {
    const image = picture.current;
    if (image?.complete === true && image.naturalWidth > 1) setLoaded(true);
  }, []);

  return (
    <div className="cover" aria-hidden="true" data-tint={coverTint(work)}>
      <span className="cover-title">{work.title}</span>
      <span className="cover-author">{work.author}</span>
      {route === null ? null : (
        <img
          ref={picture}
          className="cover-picture"
          data-loaded={loaded}
          src={route}
          alt=""
          width={96}
          height={144}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(event) => {
            setLoaded(event.currentTarget.naturalWidth > 1);
          }}
        />
      )}
    </div>
  );
}

function EditionControls(props: {
  readonly book: BookCard;
  readonly onOpen: Open;
}) {
  const { book } = props;
  if (book.md5 === null) {
    return <p className="book-missing">No downloadable copy of this one.</p>;
  }
  const named = `${book.title}, ${book.format ?? "file"}, ${metaOf(book)}`;
  return (
    <div className="book-actions">
      <DownloadControl
        md5={book.md5}
        route={bookFileRoute(book, "save")}
        plain="Download"
        named={named}
      />
      {isReadableBook(book) ? (
        <button
          type="button"
          className="pill pill-quiet"
          onClick={() => {
            props.onOpen(book);
          }}
        >
          Read here<span className="sr-only"> {named}</span>
        </button>
      ) : null}
    </div>
  );
}

function EditionMeta({ book }: { readonly book: BookCard }) {
  return (
    <p className="book-meta">
      <span className="format">{book.format ?? "File"}</span>
      <span>{metaOf(book)}</span>
    </p>
  );
}

function transitionName(named: boolean, book: BookCard): string | undefined {
  return named
    ? `book-${(book.md5 ?? book.id).replace(/[^a-z0-9]/gi, "")}`
    : undefined;
}

export function BookWorkView(props: {
  readonly work: BookWork;
  readonly named: boolean;
  readonly onOpen: Open;
}) {
  const { work } = props;
  const [best, ...others] = work.editions;
  if (best === undefined) return null;
  return (
    <li
      className="book"
      data-book-id={best.id}
      style={{ viewTransitionName: transitionName(props.named, best) }}
    >
      <CoverView work={work} />
      <div className="book-body">
        <h2 className="book-title">{work.title}</h2>
        <p className="book-author">{work.author}</p>
        <EditionMeta book={best} />
        <EditionControls book={best} onOpen={props.onOpen} />
        {others.length === 0 ? null : (
          <details className="editions">
            <summary>Other editions ({others.length})</summary>
            <ul className="edition-list">
              {others.map((edition) => (
                <li key={edition.id} className="edition">
                  <EditionMeta book={edition} />
                  <EditionControls book={edition} onOpen={props.onOpen} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

export function BookSearchView(props: {
  readonly search: BookSearch;
  readonly filter: BookFilter;
  readonly fresh: boolean;
  readonly named: boolean;
  readonly onOpen: Open;
}) {
  const { search, filter } = props;
  const works = bookWorks(filterBooks(search.books, filter));
  return (
    <div className="results">
      <p className="results-summary">
        {works.length === 0
          ? `No books found for “${search.query}”. Try a shorter title or just the author’s surname.`
          : filterAnnouncement(works.length, filter)}
      </p>
      {works.length === 0 ? null : (
        <ul className="books" data-fresh={props.fresh}>
          {works.map((work) => (
            <BookWorkView
              key={work.id}
              work={work}
              named={props.named}
              onOpen={props.onOpen}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
