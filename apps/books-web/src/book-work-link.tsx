import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { type BookWork, bookWorks } from "./book-work";
import type { ChatMessage } from "./chat-thread";

export type WorkLinks = ReadonlyMap<string, string>;

const shortest = 4;
const calledFor = 1600;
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

export function threadWorkLinks(
  messages: readonly ChatMessage[],
): ReadonlyMap<string, WorkLinks> {
  const known = new Map<string, string>();
  const links = new Map<string, WorkLinks>();
  for (const message of messages) {
    if (message.kind === "books") {
      for (const work of bookWorks(message.search.books)) {
        const words = titleWords(work.title);
        if (words.length >= shortest) {
          known.set(words, workName(message.id, work));
        }
      }
    }
    if (message.kind === "said") links.set(message.id, new Map(known));
  }
  return links;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  window.setTimeout(() => {
    delete card.dataset.called;
  }, calledFor);
}

export function WorkLinkText(props: {
  readonly text: string;
  readonly links: WorkLinks;
}): ReactNode {
  const { text, links } = props;
  if (links.size === 0) return text;
  const titles = [...links.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(${titles.map(escaped).join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );
  return text.split(pattern).map((part, index) => {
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
