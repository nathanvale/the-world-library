import { Link } from "@tanstack/react-router";
import { DownloadControl } from "./book-card-view";
import { type MouseEvent, useEffect, useRef, useState } from "react";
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
import { EnrichmentView } from "./book-enrichment-view";
import { workName } from "./book-work-link";
import { SendLinkControl } from "./send-link-control";

type Open = (book: BookCard) => void;

function metaOf(book: BookCard): string {
  return [book.year ?? "Year unknown", readableSize(book.sizeBytes)].join(
    " · ",
  );
}

export function CoverView({
  work,
  eager = false,
}: {
  readonly work: BookWork;
  readonly eager?: boolean;
}) {
  const picture = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState<boolean | undefined>(undefined);
  const route = coverRoute(work);

  useEffect(() => {
    const image = picture.current;
    setLoaded(image?.complete === true && image.naturalWidth > 1);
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
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : "auto"}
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
  readonly shared: boolean;
  readonly emphasis: "primary" | "quiet";
  readonly onOpen: Open;
}) {
  const { book } = props;
  if (book.md5 === null) {
    return <p className="book-missing">No downloadable copy of this one.</p>;
  }
  const named = `${book.title}, ${book.format ?? "file"}, ${metaOf(book)}`;
  const download = (
    <DownloadControl
      key="download"
      md5={book.md5}
      route={bookFileRoute(book, "save")}
      plain="Borrow"
      named={named}
      emphasis={props.emphasis}
    />
  );
  const readHere = isReadableBook(book) ? (
    <button
      key="read"
      type="button"
      className="pill pill-quiet"
      onClick={() => {
        props.onOpen(book);
      }}
    >
      Read here<span className="sr-only"> {named}</span>
    </button>
  ) : null;
  const share = props.shared ? (
    <SendLinkControl
      key="share"
      md5={book.md5}
      title={book.title}
      author={book.author}
    />
  ) : null;
  return <div className="book-actions">{[share, readHere, download]}</div>;
}

function EditionMeta({ book }: { readonly book: BookCard }) {
  return (
    <p className="book-meta">
      <span className="format">{book.format ?? "File"}</span>
      <span>{metaOf(book)}</span>
    </p>
  );
}

let liftedCover: HTMLElement | null = null;

function liftCover(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  liftedCover?.style.removeProperty("view-transition-name");
  liftedCover =
    event.currentTarget
      .closest(".book")
      ?.querySelector<HTMLElement>(".cover") ?? null;
  liftedCover?.style.setProperty("view-transition-name", "work-cover");
}

function transitionName(named: boolean, book: BookCard): string | undefined {
  return named
    ? `book-${(book.md5 ?? book.id).replace(/[^a-z0-9]/gi, "")}`
    : undefined;
}

export function BookWorkView(props: {
  readonly place: string;
  readonly appeal: string | null;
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
      id={workName(props.place, work)}
      tabIndex={-1}
      data-book-id={best.id}
      style={{ viewTransitionName: transitionName(props.named, best) }}
    >
      {best.md5 === null ? (
        <CoverView work={work} />
      ) : (
        <Link
          to="/works/$md5"
          params={{ md5: best.md5 }}
          className="cover-link"
          tabIndex={-1}
          aria-hidden="true"
          viewTransition
          onClick={liftCover}
        >
          <CoverView work={work} />
        </Link>
      )}
      <div className="book-body">
        <h2 className="book-title">
          {best.md5 === null ? (
            work.title
          ) : (
            <Link
              to="/works/$md5"
              params={{ md5: best.md5 }}
              className="title-link"
              viewTransition
              onClick={liftCover}
            >
              {work.title}
            </Link>
          )}
        </h2>
        <p className="book-author">{work.author}</p>
        <EnrichmentView work={work} appeal={props.appeal} />
        <EditionMeta book={best} />
        <EditionControls
          book={best}
          shared
          emphasis="primary"
          onOpen={props.onOpen}
        />
      </div>
      {others.length === 0 ? null : (
        <details className="editions">
          <summary>Other editions ({others.length})</summary>
          <ul className="edition-list">
            {others.map((edition) => (
              <li key={edition.id} className="edition">
                <EditionMeta book={edition} />
                <EditionControls
                  book={edition}
                  shared={false}
                  emphasis="quiet"
                  onOpen={props.onOpen}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

const firstShown = 6;
const arrivedSearches = new Set<string>();

export function BookSearchView(props: {
  readonly place: string;
  readonly appeal?: ReadonlyMap<string, string>;
  readonly search: BookSearch;
  readonly filter: BookFilter;
  readonly fresh: boolean;
  readonly named: boolean;
  readonly onOpen: Open;
}) {
  const { search, filter } = props;
  const works = bookWorks(filterBooks(search.books, filter));
  const [open, setOpen] = useState(false);
  const [arriving] = useState(() => !arrivedSearches.has(props.place));
  const fresh = props.fresh && arriving;

  useEffect(() => {
    arrivedSearches.add(props.place);
  }, [props.place]);
  const rest = useRef<HTMLDivElement>(null);
  const more = works.length > firstShown;

  useEffect(() => {
    const later = rest.current;
    if (later === null) return;
    if ("onbeforematch" in HTMLElement.prototype && later.hidden) {
      later.setAttribute("hidden", "until-found");
    }
    const reveal = () => {
      setOpen(true);
    };
    later.addEventListener("beforematch", reveal);
    return () => later.removeEventListener("beforematch", reveal);
  }, [more]);

  const view = (work: BookWork) => (
    <BookWorkView
      key={work.id}
      place={props.place}
      appeal={props.appeal?.get(workName(props.place, work)) ?? null}
      work={work}
      named={props.named}
      onOpen={props.onOpen}
    />
  );

  return (
    <div className="results">
      <p className="results-summary">
        {works.length === 0
          ? `No books found for “${search.query}”. Try a shorter title or just the author’s surname.`
          : filterAnnouncement(works.length, filter)}
      </p>
      {works.length === 0 ? null : (
        <ul className="books" data-fresh={fresh}>
          {works.slice(0, firstShown).map(view)}
        </ul>
      )}
      {more ? (
        <div ref={rest} className="more-books" hidden={!open}>
          <ul className="books" data-fresh={fresh}>
            {works.slice(firstShown).map(view)}
          </ul>
        </div>
      ) : null}
      {more && !open ? (
        <button
          type="button"
          className="show-books"
          onClick={() => {
            setOpen(true);
          }}
        >
          Show {works.length - firstShown} more{" "}
          {works.length - firstShown === 1 ? "book" : "books"}
        </button>
      ) : null}
    </div>
  );
}
