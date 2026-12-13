import {
  type CSSProperties,
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ScriptOnce } from "@tanstack/react-router";
import type { Enrichment } from "./book-enrichment.server";
import { readEnrichment } from "./book-server";
import type { BookWork } from "./book-work";

const mostEditions = 4;
const nearby = "240px 0px";
const asked = new Map<string, Promise<Enrichment>>();
const settled = new Map<string, Enrichment>();
const nothing: Enrichment = { description: null, rating: null };
const star =
  "M12 2.6l2.83 5.94 6.53.78-4.8 4.5 1.24 6.47L12 17.13l-5.8 3.16 1.24-6.47-4.8-4.5 6.53-.78z";

function editionsOf(work: BookWork): string[] {
  return work.editions
    .flatMap((edition) => (edition.md5 === null ? [] : [edition.md5]))
    .slice(0, mostEditions);
}

function enrichmentOf(work: BookWork, editions: string[]): Promise<Enrichment> {
  const key = editions.join(",");
  const known = asked.get(key);
  if (known !== undefined) return known;
  const next = readEnrichment({
    data: { editions, title: work.title, author: work.author },
  })
    .then((enrichment) => {
      settled.set(key, enrichment);
      return enrichment;
    })
    .catch(() => {
      asked.delete(key);
      return nothing;
    });
  asked.set(key, next);
  return next;
}

function Stars(props: { readonly average: number }) {
  const row = [0, 1, 2, 3, 4];
  const shape = (filled: boolean) => (
    <svg viewBox="0 0 120 24" className="stars-row" aria-hidden="true">
      {row.map((index) => (
        <path
          key={index}
          d={star}
          transform={`translate(${String(index * 24)} 0)`}
          fill={filled ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
  const filled: CSSProperties & { readonly "--filled": string } = {
    "--filled": `${String((props.average / 5) * 100)}%`,
  };
  return (
    <span className="stars" style={filled}>
      {shape(false)}
      <span className="stars-filled">{shape(true)}</span>
    </span>
  );
}

function measureOnServer(box: string): string {
  return `(function(){var b=document.getElementById(${JSON.stringify(box)});var p=b&&b.firstElementChild;if(p===null||p.scrollHeight<=p.clientHeight+1)return;var s=window.longerDescriptions;if(!s){s=new CSSStyleSheet();document.adoptedStyleSheets=document.adoptedStyleSheets.concat(s);window.longerDescriptions=s}s.insertRule("#"+CSS.escape(b.id)+" > .description-more{display:revert}")})()`;
}

function Description(props: { readonly text: string }) {
  const text = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [longer, setLonger] = useState(false);
  const box = useId();
  useLayoutEffect(() => {
    const shown = text.current;
    if (shown !== null) setLonger(shown.scrollHeight > shown.clientHeight + 1);
  }, [props.text]);
  return (
    <>
      <div
        id={box}
        className="description-box"
        data-longer={longer ? "" : undefined}
      >
        <p ref={text} className="book-description" data-open={open}>
          {props.text}
        </p>
        <button
          type="button"
          className="description-more"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? "Less" : "More"}
        </button>
      </div>
      <ScriptOnce>{measureOnServer(box)}</ScriptOnce>
    </>
  );
}

function Shown(props: {
  readonly enrichment: Enrichment;
  readonly again: boolean;
}) {
  const { description, rating } = props.enrichment;
  if (description === null && rating === null) return null;
  return (
    <div className="enrichment-slot">
      <div className="enrichment-arrived" data-again={props.again}>
        {rating === null ? null : (
          <p
            className="book-rating"
            role="img"
            aria-label={`Rated ${String(rating.average)} out of 5 by ${rating.count.toLocaleString("en-AU")} readers on Open Library`}
          >
            <Stars average={rating.average} />
            <span aria-hidden="true">
              {rating.average.toFixed(1)} ·{" "}
              {rating.count.toLocaleString("en-AU")} ratings
            </span>
          </p>
        )}
        {description === null ? null : <Description text={description} />}
      </div>
    </div>
  );
}

function Waiting() {
  return (
    <div className="enrichment-slot">
      <div className="enrichment-waiting" aria-hidden="true">
        <span className="waiting-rating">
          <svg viewBox="0 0 120 24" className="waiting-stars">
            {[0, 1, 2, 3, 4].map((index) => (
              <path
                key={index}
                d={star}
                transform={`translate(${String(index * 24)} 0)`}
              />
            ))}
          </svg>
          <span className="waiting-bar waiting-count" />
        </span>
        <span className="waiting-bar waiting-line" />
      </div>
    </div>
  );
}

const enrichmentRead = createContext<ReadonlyMap<string, Enrichment>>(
  new Map(),
);

export function WithEnrichment(props: {
  readonly enrichment: ReadonlyMap<string, Enrichment>;
  readonly children: ReactNode;
}) {
  return (
    <enrichmentRead.Provider value={props.enrichment}>
      {props.children}
    </enrichmentRead.Provider>
  );
}

export function EnrichmentView(props: {
  readonly work: BookWork;
  readonly appeal: string | null;
}) {
  const place = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const editions = editionsOf(props.work);
  const wanted = editions.length > 0;
  const key = editions.join(",");
  const known = useContext(enrichmentRead).get(editions[0] ?? "");
  const ready = settled.get(key) ?? known;

  useEffect(() => {
    if (known !== undefined) settled.set(key, known);
  }, [key, known]);

  useEffect(() => {
    const shown = place.current;
    if (shown === null || near || !wanted || ready !== undefined) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          watch.disconnect();
        }
      },
      { rootMargin: nearby },
    );
    watch.observe(shown);
    return () => watch.disconnect();
  }, [near, wanted, ready]);

  return (
    <div ref={place} className="enrichment">
      {props.appeal === null ? null : (
        <p className="book-appeal">
          <strong>The librarian:</strong> {props.appeal}
        </p>
      )}
      {!wanted ? null : (
        <EnrichmentSlot
          ready={ready}
          near={near}
          read={() => enrichmentOf(props.work, editions)}
        />
      )}
    </div>
  );
}

function EnrichmentSlot(props: {
  readonly ready: Enrichment | undefined;
  readonly near: boolean;
  readonly read: () => Promise<Enrichment>;
}) {
  const [arrived, setArrived] = useState<Enrichment | undefined>(undefined);
  const { ready, near, read } = props;
  useEffect(() => {
    if (ready !== undefined || !near) return;
    let current = true;
    void read().then((enrichment) => {
      if (current) setArrived(enrichment);
    });
    return () => {
      current = false;
    };
  }, [ready, near]);
  if (ready !== undefined) return <Shown enrichment={ready} again />;
  if (arrived !== undefined)
    return <Shown enrichment={arrived} again={false} />;
  return <Waiting />;
}
