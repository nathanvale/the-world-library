import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { type BookWork, bookWorks } from "./book-work";
import type { ChatMessage } from "./chat-thread";

export type WorkLinks = ReadonlyMap<string, string>;

const shortest = 4;
const calledFor = 4000;
let request = 0;

function settledMotion(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth";
}

export function workName(place: string, work: BookWork): string {
  const key = work.id.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `book-${place}-${key}`;
}

function titleWords(title: string): string {
  return (title.split(/[:;]/)[0] ?? "").trim().toLowerCase();
}

type Candidate = { readonly place: string; readonly surname: string };

function surnameOf(author: string): string {
  const words = author.toLowerCase().match(/\p{L}+/gu) ?? [];
  return words.at(-1) ?? "";
}

function chosen(candidates: readonly Candidate[], said: string): string {
  const named = said.toLowerCase();
  const byAuthor = candidates.find(
    (each) => each.surname.length > 1 && named.includes(each.surname),
  );
  return (byAuthor ?? candidates[0])?.place ?? "";
}

function searchCandidates(
  place: string,
  books: Parameters<typeof bookWorks>[0],
): Map<string, Candidate[]> {
  const found = new Map<string, Candidate[]>();
  for (const work of bookWorks(books)) {
    const words = titleWords(work.title);
    if (words.length < shortest) continue;
    const candidate = {
      place: workName(place, work),
      surname: surnameOf(work.author),
    };
    found.set(words, [...(found.get(words) ?? []), candidate]);
  }
  return found;
}

function chosenLinks(
  known: ReadonlyMap<string, readonly Candidate[]>,
  said: string,
): WorkLinks {
  return new Map(
    [...known].map(([words, candidates]) => [words, chosen(candidates, said)]),
  );
}

export function threadWorkLinks(
  messages: readonly ChatMessage[],
): ReadonlyMap<string, WorkLinks> {
  const known = new Map<string, readonly Candidate[]>();
  const links = new Map<string, WorkLinks>();
  for (const message of messages) {
    if (message.kind === "books") {
      for (const [words, candidates] of searchCandidates(
        message.id,
        message.search.books,
      )) {
        known.set(words, candidates);
      }
    }
    if (message.kind === "said") {
      links.set(message.id, chosenLinks(known, message.text));
    }
  }
  return links;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function titlePattern(titles: readonly string[]): RegExp {
  const longest = [...titles].sort((a, b) => b.length - a.length);
  return new RegExp(
    `(?<![\\p{L}\\p{N}])(${longest.map(escaped).join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );
}

export function threadAppeal(
  messages: readonly ChatMessage[],
): ReadonlyMap<string, string> {
  const appeal = new Map<string, string>();
  for (const [id, links] of threadWorkLinks(messages)) {
    const said = messages.find((message) => message.id === id);
    if (said?.kind !== "said" || links.size === 0) continue;
    const pattern = titlePattern([...links.keys()]);
    for (const line of said.text.split("\n")) {
      const plain = line
        .replace(/^\s*[-*\u2022]\s+/, "")
        .replace(/\*+/g, "")
        .trim();
      const named = [...plain.matchAll(pattern)].map((found) =>
        (found[1] ?? "").toLowerCase(),
      );
      const [only] = named;
      const place = only === undefined ? undefined : links.get(only);
      if (
        named.length === 1 &&
        place !== undefined &&
        plain.length > (only?.length ?? 0) + 20
      ) {
        appeal.set(place, plain);
      }
    }
  }
  return appeal;
}

function scrolled(thread: HTMLElement, options: ScrollToOptions) {
  const result: unknown = thread.scrollTo(options);
  if (result instanceof Promise) return result.then(() => undefined);
  return new Promise<void>((resolve) => {
    let timer = 0;
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(finish, 100);
    };
    const finish = () => {
      window.clearTimeout(timer);
      thread.removeEventListener("scrollend", finish);
      thread.removeEventListener("scroll", settle);
      resolve();
    };
    thread.addEventListener("scrollend", finish, { once: true });
    thread.addEventListener("scroll", settle, { passive: true });
    timer = window.setTimeout(finish, 100);
  });
}

async function showWork(place: string) {
  request += 1;
  const asked = request;
  const closed = document.getElementById(place)?.closest("[hidden]");
  if (closed !== null && closed !== undefined) {
    flushSync(() => closed.dispatchEvent(new Event("beforematch")));
  }
  const card = document.getElementById(place);
  const thread = card?.closest<HTMLElement>(".thread");
  if (card === null || thread === null || thread === undefined) return;
  const room = Math.max(0, (thread.clientHeight - card.offsetHeight) / 2);
  const top =
    thread.scrollTop +
    card.getBoundingClientRect().top -
    thread.getBoundingClientRect().top -
    room;
  await scrolled(thread, { top: Math.max(0, top), behavior: settledMotion() });
  if (asked !== request) return;
  card.focus({ preventScroll: true });
  card.dataset.called = "true";
  const settle = () => {
    window.clearTimeout(fallback);
    card.removeEventListener("animationend", faded);
    delete card.dataset.called;
  };
  const faded = (event: AnimationEvent) => {
    if (event.target === card && event.animationName === "book-called") {
      settle();
    }
  };
  const fallback = window.setTimeout(settle, calledFor + 500);
  card.addEventListener("animationend", faded);
}

export function WorkLinkText(props: {
  readonly text: string;
  readonly links: WorkLinks;
}): ReactNode {
  const { text, links } = props;
  if (links.size === 0) return text;
  return text.split(titlePattern([...links.keys()])).map((part, index) => {
    const place = links.get(part.toLowerCase());
    const key = `${String(index)}-${part}`;
    if (place === undefined || index % 2 === 0) return part;
    return (
      <a
        key={key}
        className="work-link"
        href={`#${place}`}
        onClick={(event) => {
          event.preventDefault();
          void showWork(place);
        }}
      >
        {part}
      </a>
    );
  });
}
