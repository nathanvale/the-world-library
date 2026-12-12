import { useEffect, useRef, useState } from "react";
import {
  type BookCard,
  type BookSearch,
  bookFileRoute,
  filterWords,
  isReadableBook,
  readableSize,
} from "./book-card";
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
  readonly title: string;
  readonly onOpen: Open;
}) {
  const { book, title } = props;
  if (book.md5 === null) {
    return <p className="book-missing">No downloadable copy of this one.</p>;
  }
  const named = `${title}, ${book.format ?? "file"}, ${metaOf(book)}`;
  return (
    <div className="book-actions">
      <a className="pill pill-primary" href={bookFileRoute(book, "save")}>
        Download<span className="sr-only"> {named}</span>
      </a>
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

export function BookWorkView(props: {
  readonly work: BookWork;
  readonly onOpen: Open;
}) {
  const { work } = props;
  const [best, ...others] = work.editions;
  if (best === undefined) return null;
  const shown = { ...best, title: work.title, author: work.author };
  return (
    <li className="book" data-book-id={best.id}>
      <CoverView work={work} />
      <div className="book-body">
        <h2 className="book-title">{work.title}</h2>
        <p className="book-author">{work.author}</p>
        <EditionMeta book={best} />
        <EditionControls
          book={shown}
          title={work.title}
          onOpen={props.onOpen}
        />
        {others.length === 0 ? null : (
          <details className="editions">
            <summary>Other editions ({others.length})</summary>
            <ul className="edition-list">
              {others.map((edition) => (
                <li key={edition.id} className="edition">
                  <EditionMeta book={edition} />
                  <EditionControls
                    book={{
                      ...edition,
                      title: work.title,
                      author: work.author,
                    }}
                    title={work.title}
                    onOpen={props.onOpen}
                  />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

function summaryOf(search: BookSearch, shown: number): string {
  const kind = filterWords(search.filter).join(", ");
  if (shown === 0) return `No books found for “${search.query}” in ${kind}.`;
  const books = shown === 1 ? "1 book" : `${String(shown)} books`;
  return `Found ${search.total.toLocaleString("en-AU")} matches. Showing ${books}.`;
}

function WidenControls(props: {
  readonly search: BookSearch;
  readonly busy: boolean;
  readonly onAsk: (text: string) => void;
}) {
  const { filter, query } = props.search;
  const widen = [
    ...(filter.formats.length > 0
      ? [
          {
            label: "Show other formats",
            ask: `Show other formats for “${query}”`,
          },
        ]
      : []),
    ...(filter.language === null
      ? []
      : [
          {
            label: "Show other languages",
            ask: `Show other languages for “${query}”`,
          },
        ]),
  ];
  return (
    <>
      {widen.map((choice) => (
        <li key={choice.label}>
          <button
            type="button"
            className="chip chip-action"
            aria-disabled={props.busy}
            onClick={() => {
              if (!props.busy) props.onAsk(choice.ask);
            }}
          >
            {choice.label}
          </button>
        </li>
      ))}
    </>
  );
}

export function BookSearchView(props: {
  readonly search: BookSearch;
  readonly latest: boolean;
  readonly busy: boolean;
  readonly onOpen: Open;
  readonly onAsk: (text: string) => void;
}) {
  const { search } = props;
  const works = bookWorks(search.books);
  return (
    <div className="results">
      <p className="results-summary">{summaryOf(search, works.length)}</p>
      <ul className="chips" aria-label="Showing">
        {filterWords(search.filter).map((word) => (
          <li key={word} className="chip">
            {word}
          </li>
        ))}
        {props.latest ? (
          <WidenControls
            search={search}
            busy={props.busy}
            onAsk={props.onAsk}
          />
        ) : null}
      </ul>
      {works.length === 0 ? null : (
        <ul className="books">
          {works.map((work) => (
            <BookWorkView key={work.id} work={work} onOpen={props.onOpen} />
          ))}
        </ul>
      )}
    </div>
  );
}
