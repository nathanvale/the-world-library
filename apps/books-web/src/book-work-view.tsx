import { Link } from "@tanstack/react-router";
import {
  shownInFull,
  useChatRoute,
  useSaveInRoute,
  withShownInFull,
} from "./chat-route";
import { DownloadControl } from "./book-card-view";
import {
  type MouseEvent,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  cardTitleSize,
  coverTitleSize,
  cutTitle,
  shownTitle,
} from "./book-title";
import { EnrichmentView } from "./book-enrichment-view";
import { workName } from "./book-work-link";
import { SendLinkControl } from "./send-link-control";
import { pageOpen, usePageKey } from "./open-page";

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
      <span className="cover-title">
        {cutTitle(shownTitle(work.title).title, coverTitleSize)}
      </span>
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
          fetchPriority={eager ? "high" : undefined}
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
  const title = shownTitle(book.title).title;
  const named = `${title}, ${book.format ?? "file"}, ${metaOf(book)}`;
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
      title={title}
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

type Lifted = { readonly place: string; readonly md5: string };

let lifted: Lifted | null = null;

export function opensFromChat(md5: string): boolean {
  return lifted?.md5 === md5;
}

function liftWork(event: MouseEvent<HTMLAnchorElement>, md5: string) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const card = event.currentTarget.closest<HTMLElement>(".book");
  if (card === null) return;
  for (const held of document.querySelectorAll<HTMLElement>(
    ".book[data-lifted]",
  )) {
    delete held.dataset.lifted;
  }
  card.dataset.lifted = "true";
  lifted = { place: card.id, md5 };
}

type WorkProps = {
  readonly place: string;
  readonly appeal: string | null;
  readonly work: BookWork;
  readonly named: boolean;
  readonly onOpen: Open;
};

function sameWork(a: BookWork, b: BookWork): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.author === b.author &&
    a.book?.id === b.book?.id &&
    a.editions.length === b.editions.length &&
    a.editions.every((edition, index) => edition.id === b.editions[index]?.id)
  );
}

function sameWorkProps(a: WorkProps, b: WorkProps): boolean {
  return (
    a.place === b.place &&
    a.appeal === b.appeal &&
    a.named === b.named &&
    a.onOpen === b.onOpen &&
    sameWork(a.work, b.work)
  );
}

export const BookWorkView = memo(function BookWorkView(props: WorkProps) {
  const { work } = props;
  const [best, ...others] = work.editions;
  if (best === undefined) return null;
  const place = workName(props.place, work);
  const shown = shownTitle(work.title);
  const heading = (
    <>
      {cutTitle(shown.title, cardTitleSize)}
      {shown.subtitle === null ? null : (
        <>
          {" "}
          <span className="book-subtitle">
            {cutTitle(shown.subtitle, cardTitleSize)}
          </span>
        </>
      )}
    </>
  );
  const md5 = best.md5;
  return (
    <li
      className="book"
      id={place}
      tabIndex={-1}
      data-book-id={best.id}
      data-lifted={lifted?.place === place ? true : undefined}
      style={{ viewTransitionName: props.named ? "match-element" : undefined }}
    >
      {md5 === null ? (
        <CoverView work={work} />
      ) : (
        <Link
          to="/works/$md5"
          params={{ md5 }}
          className="cover-link"
          tabIndex={-1}
          aria-hidden="true"
          onClick={(event) => {
            liftWork(event, md5);
          }}
        >
          <CoverView work={work} />
        </Link>
      )}
      <div className="book-body">
        <h2 className="book-title">
          {md5 === null ? (
            heading
          ) : (
            <Link
              to="/works/$md5"
              params={{ md5 }}
              className="title-link"
              onClick={(event) => {
                liftWork(event, md5);
              }}
            >
              {heading}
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
}, sameWorkProps);

const firstShown = 6;
const arrivedSearches = new Set<string>();
const openSearches = new Set<string>();

function useShownInFull(place: string) {
  const routed = useChatRoute();
  const saveInRoute = useSaveInRoute();
  const [chosenOpen, setOpen] = useState(() => openSearches.has(place));
  function showInFull() {
    openSearches.add(place);
    setOpen(true);
    saveInRoute((now) => withShownInFull(now, place));
  }
  return { open: chosenOpen || shownInFull(routed, place), showInFull };
}

const restBatch = 6;

function useRestInBatches(given: {
  readonly fresh: boolean;
  readonly open: boolean;
  readonly rest: number;
}): number {
  const { rest } = given;
  const later = given.fresh && !given.open;
  const [shown, setShown] = useState(later ? 0 : rest);
  const all = later ? shown : rest;
  useEffect(() => {
    if (all >= rest) return;
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        setShown(all + restBatch);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [all, rest]);
  return Math.min(all, rest);
}

function useShownWhenFound(more: boolean, showInFull: () => void) {
  const rest = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const later = rest.current;
    if (later === null) return;
    if ("onbeforematch" in HTMLElement.prototype && later.hidden) {
      later.setAttribute("hidden", "until-found");
    }
    const reveal = () => {
      showInFull();
    };
    later.addEventListener("beforematch", reveal);
    return () => later.removeEventListener("beforematch", reveal);
  }, [more]);
  return rest;
}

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
  const filterKey = JSON.stringify(filter);
  const works = useMemo(
    () => bookWorks(filterBooks(search.books, filter)),
    [search.books, filterKey],
  );
  const { open, showInFull } = useShownInFull(props.place);
  const key = usePageKey();
  const [arriving] = useState(
    () => pageOpen(key) && !arrivedSearches.has(props.place),
  );
  const fresh = props.fresh && arriving;

  useEffect(() => {
    arrivedSearches.add(props.place);
  }, [props.place]);
  const more = works.length > firstShown;
  const restShown = useRestInBatches({
    fresh,
    open,
    rest: works.length - firstShown,
  });
  const rest = useShownWhenFound(more, showInFull);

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
            {works.slice(firstShown, firstShown + restShown).map(view)}
          </ul>
        </div>
      ) : null}
      {more && !open ? (
        <button type="button" className="show-books" onClick={showInFull}>
          Show {works.length - firstShown} more{" "}
          {works.length - firstShown === 1 ? "book" : "books"}
        </button>
      ) : null}
    </div>
  );
}
