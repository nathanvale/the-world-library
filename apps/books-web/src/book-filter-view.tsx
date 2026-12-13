import { useState } from "react";
import {
  type ChatRoute,
  routeFilter,
  useChatRoute,
  useSaveInRoute,
  withFilter,
} from "./chat-route";
import { flushSync } from "react-dom";
import type { BookCard } from "./book-card";
import {
  type BookFilter,
  type FilterChip,
  filterBooks,
  filterChips,
  filterAnnouncement,
  startFilter,
  toggledFilter,
} from "./book-filter";
import { bookWorks } from "./book-work";
import type { ChatMessage } from "./chat-thread";

type Chosen = {
  readonly id: string;
  readonly filter: BookFilter;
  readonly turn: number;
};

export type ThreadFilter = {
  readonly id: string | null;
  readonly filter: BookFilter;
  readonly chips: readonly FilterChip[];
  readonly touched: boolean;
  readonly spoken: { readonly turn: number; readonly words: string } | null;
};

export function workBooks(
  books: readonly BookCard[],
  filter: BookFilter,
): BookCard[] {
  return bookWorks(filterBooks(books, filter)).flatMap((work) =>
    work.book === null ? [] : [work.book],
  );
}

const chosenFilters = new Map<string, BookFilter>();

function rememberedFilter(
  messages: readonly ChatMessage[],
  routed: ChatRoute = {},
): Chosen | null {
  const latest = messages.findLast((message) => message.kind === "books");
  const filter =
    latest === undefined
      ? undefined
      : (chosenFilters.get(latest.id) ?? routeFilter(routed, latest.id));
  return latest === undefined || filter === undefined
    ? null
    : { id: latest.id, filter, turn: 0 };
}

export function threadFilter(
  messages: readonly ChatMessage[],
  chosen: Chosen | null,
  routed: ChatRoute = {},
): ThreadFilter {
  const latest = messages.findLast((message) => message.kind === "books");
  const books = latest?.kind === "books" ? latest.search.books : [];
  const own =
    chosen !== null && chosen.id === latest?.id
      ? chosen
      : rememberedFilter(messages, routed);
  const filter = own?.filter ?? startFilter(books);
  return {
    id: latest?.id ?? null,
    filter,
    chips: filterChips(books, filter),
    touched: own !== null,
    spoken:
      own === null
        ? null
        : {
            turn: own.turn,
            words: filterAnnouncement(workBooks(books, filter).length, filter),
          },
  };
}

type CardName = { readonly title: string; readonly author: string };

function cardName(card: Element): CardName {
  return {
    title: card.querySelector(".book-title")?.textContent ?? "",
    author: card.querySelector(".book-author")?.textContent ?? "",
  };
}

function shownCards(thread: HTMLElement): HTMLElement[] {
  return [...thread.querySelectorAll<HTMLElement>(".book")].filter((card) =>
    card.checkVisibility(),
  );
}

function sameCard(
  cards: readonly HTMLElement[],
  name: CardName,
): HTMLElement | undefined {
  const titled = cards.filter((card) => cardName(card).title === name.title);
  return (
    titled.find((card) => cardName(card).author === name.author) ?? titled[0]
  );
}

function readingPlace(): () => void {
  const thread = document.querySelector<HTMLElement>(".thread");
  if (thread === null) return () => undefined;
  const pinned =
    thread.scrollHeight - thread.scrollTop - thread.clientHeight <= 1;
  const edge = thread.getBoundingClientRect().top;
  const cards = shownCards(thread);
  const first = cards.findIndex(
    (card) => card.getBoundingClientRect().bottom > edge,
  );
  const watched = (first < 0 ? [] : cards.slice(first)).map((card) => ({
    name: cardName(card),
    top: card.getBoundingClientRect().top,
  }));
  return () => {
    if (pinned) {
      thread.scrollTo({ top: thread.scrollHeight, behavior: "instant" });
      return;
    }
    const after = shownCards(thread);
    for (const { name, top } of watched) {
      const card = sameCard(after, name);
      if (card === undefined) continue;
      holdCard(thread, card, top);
      return;
    }
  };
}

const settleWindow = 1500;

function holdCard(thread: HTMLElement, card: HTMLElement, top: number): void {
  const align = () => {
    const off = card.getBoundingClientRect().top - top;
    if (Math.abs(off) >= 1) {
      thread.scrollTo({ top: thread.scrollTop + off, behavior: "instant" });
    }
  };
  align();
  const content = thread.firstElementChild;
  if (content === null) return;
  const watch = new ResizeObserver(align);
  const release = () => {
    watch.disconnect();
    window.clearTimeout(timer);
    for (const kind of ["wheel", "touchstart", "keydown"]) {
      thread.removeEventListener(kind, release);
    }
  };
  const timer = window.setTimeout(release, settleWindow);
  for (const kind of ["wheel", "touchstart", "keydown"]) {
    thread.addEventListener(kind, release, { passive: true });
  }
  watch.observe(content);
}

function withMotion(change: () => void): void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const keepPlace = readingPlace();
  const settle = () => {
    flushSync(change);
    keepPlace();
  };
  if (still || !("startViewTransition" in document)) {
    settle();
    return;
  }
  document.startViewTransition(settle);
}

export function useBookFilter(messages: readonly ChatMessage[]) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const routed = useChatRoute();
  const saveInRoute = useSaveInRoute();
  const filtering = threadFilter(messages, chosen, routed);
  function press(chip: FilterChip) {
    const { id, filter } = filtering;
    if (chip.disabled || id === null) return;
    const next = toggledFilter(filter, chip.kind, chip.value);
    chosenFilters.set(id, next);
    withMotion(() => {
      setChosen({ id, filter: next, turn: (chosen?.turn ?? 0) + 1 });
    });
    saveInRoute((now) => withFilter(now, id, next));
  }
  return { ...filtering, press };
}

export function FilterChips(props: {
  readonly chips: readonly FilterChip[];
  readonly onPress: (chip: FilterChip) => void;
}) {
  if (props.chips.length === 0) return null;
  return (
    <fieldset className="filter-row">
      <legend className="sr-only">Filter these results</legend>
      {props.chips.map((chip) => (
        <button
          key={`${chip.kind}:${chip.value}`}
          type="button"
          className="filter-chip"
          data-kind={chip.kind}
          aria-pressed={chip.on}
          aria-disabled={chip.disabled}
          onClick={() => {
            props.onPress(chip);
          }}
        >
          {chip.label}
          <span className="filter-count">
            <span className="sr-only">, </span>
            {chip.count}
            <span className="sr-only"> books</span>
          </span>
        </button>
      ))}
    </fieldset>
  );
}
