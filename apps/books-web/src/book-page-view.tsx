import type { CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { DownloadControl } from "./book-card-view";
import { type BookCard, bookFileRoute, readableSize } from "./book-card";
import { EnrichmentView } from "./book-enrichment-view";
import { bookWorks, coverTint } from "./book-work";
import { CoverView } from "./book-work-view";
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

function factsOf(book: BookCard): Fact[] {
  return [
    { name: "Format", value: (book.format ?? "File").toUpperCase() },
    { name: "Year", value: book.year ?? "Unknown" },
    { name: "Size", value: readableSize(book.sizeBytes) },
    {
      name: "Language",
      value:
        book.languages.length === 0
          ? "Unknown"
          : book.languages.map(languageOf).join(", "),
    },
  ];
}

function step(index: number): CSSProperties & { readonly "--step": string } {
  return { "--step": String(index) };
}

export function BookPageView({ book }: { readonly book: BookCard }) {
  const [work] = bookWorks([book]);
  if (work === undefined || book.md5 === null) return null;
  const named = `${work.title}, ${book.format ?? "file"}`;
  return (
    <main className="work-page" data-tint={coverTint(work)}>
      <Link to="/" className="work-home" viewTransition>
        <span aria-hidden="true">←</span> Bestie Books
      </Link>
      <article className="work-spread" aria-labelledby="work-title">
        <div className="work-stage">
          <span className="work-glow" aria-hidden="true" />
          <div className="work-book">
            <CoverView work={work} />
            <span className="work-pages" aria-hidden="true" />
          </div>
          <span className="work-floor" aria-hidden="true" />
        </div>
        <div className="work-facts">
          <h1 id="work-title" className="work-title" style={step(0)}>
            {work.title}
          </h1>
          <p className="work-author" style={step(1)}>
            {work.author}
          </p>
          <div className="work-about" style={step(2)}>
            <EnrichmentView work={work} appeal={null} />
          </div>
          <dl className="work-details" style={step(3)}>
            {factsOf(book).map((fact) => (
              <div key={fact.name}>
                <dt>{fact.name}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
          <div className="work-actions" style={step(4)}>
            <DownloadControl
              md5={book.md5}
              route={bookFileRoute(book, "save")}
              plain="Download"
              named={named}
            />
            <SendLinkControl
              md5={book.md5}
              title={work.title}
              author={work.author}
            />
          </div>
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
