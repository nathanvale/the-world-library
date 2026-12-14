import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Link, useHydrated, useNavigate } from "@tanstack/react-router";
import { DownloadControl } from "./book-card-view";
import { type BookCard, bookFileRoute, readableSize } from "./book-card";
import { EnrichmentView, WithEnrichment } from "./book-enrichment-view";
import { toChat } from "./chat-read";
import type { Enrichment } from "./book-enrichment.server";
import { bookWorks, coverTint } from "./book-work";
import { CoverView, opensFromChat } from "./book-work-view";
import { useTextSize } from "./chat-title-view";
import { shownTitle, titleLine } from "./book-title";
import { SendLinkControl } from "./send-link-control";

type Fact = { readonly name: string; readonly value: string };

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

function languageOf(code: string): string {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
}

function factsOf(book: BookCard, shown: string): Fact[] {
  const facts: Fact[] = [];
  if (book.title.trim() !== shown) {
    facts.push({ name: "Full title", value: book.title });
  }
  facts.push({ name: "Format", value: (book.format ?? "File").toUpperCase() });
  if (book.year !== null) facts.push({ name: "Year", value: book.year });
  facts.push({ name: "Size", value: readableSize(book.sizeBytes) });
  if (book.languages.length > 0) {
    facts.push({
      name: "Language",
      value: book.languages.map(languageOf).join(", "),
    });
  }
  return facts;
}

function step(index: number): CSSProperties & { readonly "--step": string } {
  return { "--step": String(index) };
}

function afterTransition(then: () => void) {
  const running: unknown = Reflect.get(document, "activeViewTransition");
  if (
    typeof ViewTransition !== "undefined" &&
    running instanceof ViewTransition
  )
    void running.finished.finally(then);
  else then();
}

type Alive = "swaying" | "resting";

type AliveStrength = "soft" | "strong";

function aliveStrengthOf(search: string): AliveStrength | undefined {
  const asked = new URLSearchParams(search).get("alive");
  return asked === "soft" || asked === "strong" ? asked : undefined;
}

function useAliveStrength(): AliveStrength | undefined {
  const [strength, setStrength] = useState<AliveStrength>();
  useEffect(() => {
    setStrength(aliveStrengthOf(window.location.search));
  }, []);
  return strength;
}

function useAlive(): Alive | undefined {
  const [alive, setAlive] = useState<Alive>();
  useEffect(() => {
    let arrived = false;
    let gone = false;
    const show = () => {
      if (arrived && !gone) setAlive(document.hidden ? "resting" : "swaying");
    };
    afterTransition(() => {
      arrived = true;
      show();
    });
    document.addEventListener("visibilitychange", show);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", show);
    };
  }, []);
  return alive;
}

const aliveMotions = new Set([
  "book-breeze",
  "book-breath",
  "cover-sheen",
  "floor-breath",
  "glow-alive",
]);

const settleMilliseconds = 900;

function aliveAnimations(page: Element): CSSAnimation[] {
  return page
    .getAnimations({ subtree: true })
    .filter(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation &&
        aliveMotions.has(animation.animationName),
    );
}

function useHold() {
  const page = useRef<HTMLElement>(null);
  const settling = useRef(0);
  const [held, setHeld] = useState(false);
  function hold(still: boolean) {
    setHeld(still);
    const shown = page.current;
    if (shown === null) return;
    const motions = aliveAnimations(shown);
    const from = motions[0]?.playbackRate ?? 1;
    const to = still ? 0 : 1;
    const started = performance.now();
    cancelAnimationFrame(settling.current);
    const ease = (now: number) => {
      const done = Math.min(1, (now - started) / settleMilliseconds);
      const eased = done * done * (3 - 2 * done);
      for (const motion of motions) {
        motion.playbackRate = from + (to - from) * eased;
      }
      if (done < 1) settling.current = requestAnimationFrame(ease);
    };
    settling.current = requestAnimationFrame(ease);
  }
  useEffect(() => () => cancelAnimationFrame(settling.current), []);
  return { page, held, hold };
}

function useFocusOnArrival() {
  const heading = useRef<HTMLHeadingElement>(null);
  const hydrated = useHydrated();
  const [moved] = useState(hydrated);
  useEffect(() => {
    if (!moved) return;
    afterTransition(() => heading.current?.focus({ preventScroll: true }));
  }, [moved]);
  return heading;
}

export function BookPageView({
  book,
  enrichment,
}: {
  readonly book: BookCard;
  readonly enrichment: Enrichment | null;
}) {
  const [textSize] = useTextSize();
  const [lifted] = useState(() => book.md5 !== null && opensFromChat(book.md5));
  const navigate = useNavigate();
  const heading = useFocusOnArrival();
  const alive = useAlive();
  const aliveStrength = useAliveStrength();
  const { page, held, hold } = useHold();
  const [work] = bookWorks([book]);
  if (work === undefined || book.md5 === null) return null;
  const shown = shownTitle(work.title);
  const named = `${shown.title}, ${book.format ?? "file"}`;
  return (
    <main
      ref={page}
      className="work-page"
      data-tint={coverTint(work)}
      data-text-size={textSize}
      data-arrival={lifted ? "lifted" : undefined}
      data-alive={alive}
      data-alive-strength={aliveStrength}
    >
      <Link
        to="/"
        className="work-home"
        onClick={(event) => {
          const session = toChat();
          if (session === null) return;
          event.preventDefault();
          void navigate({
            to: "/chat/$session",
            params: { session },
          });
        }}
      >
        <span aria-hidden="true">←</span> Bestie Books
      </Link>
      <article className="work-spread" aria-labelledby="work-title">
        <div className="work-stage">
          <span className="work-glow" aria-hidden="true" />
          <div className="work-book">
            <CoverView work={work} eager />
            <span className="work-pages" aria-hidden="true" />
          </div>
          <span className="work-floor" aria-hidden="true" />
          <button
            type="button"
            className="work-hold"
            aria-pressed={held}
            onClick={() => {
              hold(!held);
            }}
          >
            <span className="sr-only">Hold the book still</span>
          </button>
        </div>
        <div className="work-facts">
          <h1
            ref={heading}
            id="work-title"
            className="work-title"
            tabIndex={-1}
            style={step(0)}
          >
            {shown.title}
            {shown.subtitle === null ? null : (
              <>
                {" "}
                <span className="work-subtitle">{shown.subtitle}</span>
              </>
            )}
          </h1>
          <p className="work-author" style={step(1)}>
            {work.author}
          </p>
          <div className="work-actions" style={step(2)}>
            <DownloadControl
              md5={book.md5}
              route={bookFileRoute(book, "save")}
              plain="Borrow"
              named={named}
            />
            <SendLinkControl
              md5={book.md5}
              title={shown.title}
              author={work.author}
            />
          </div>
          <div className="work-about" style={step(3)}>
            <WithEnrichment
              enrichment={
                new Map(enrichment === null ? [] : [[book.md5, enrichment]])
              }
            >
              <EnrichmentView work={work} appeal={null} />
            </WithEnrichment>
          </div>
          <dl className="work-details" style={step(4)}>
            {factsOf(book, titleLine(shown)).map((fact) => (
              <div key={fact.name}>
                <dt>{fact.name}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </article>
    </main>
  );
}

export function EmptyBookView() {
  return (
    <main className="work-page work-missing">
      <h1 className="work-title">This book isn't in the catalogue any more</h1>
      <p className="work-author">
        The link may be old. Ask the librarian for it by name.
      </p>
      <Link to="/" className="pill pill-primary">
        Open Bestie Books
      </Link>
    </main>
  );
}
