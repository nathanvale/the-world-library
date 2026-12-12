import { useState } from "react";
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

export function threadFilter(
  messages: readonly ChatMessage[],
  chosen: Chosen | null,
): ThreadFilter {
  const latest = messages.findLast((message) => message.kind === "books");
  const books = latest?.kind === "books" ? latest.search.books : [];
  const own = chosen !== null && chosen.id === latest?.id ? chosen : null;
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

function withMotion(change: () => void): void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !("startViewTransition" in document)) {
    change();
    return;
  }
  document.startViewTransition(() => {
    flushSync(change);
  });
}

export function useBookFilter(messages: readonly ChatMessage[]) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const filtering = threadFilter(messages, chosen);
  function press(chip: FilterChip) {
    const { id, filter } = filtering;
    if (chip.disabled || id === null) return;
    withMotion(() => {
      setChosen({
        id,
        filter: toggledFilter(filter, chip.kind, chip.value),
        turn: (chosen?.turn ?? 0) + 1,
      });
    });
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
            <span className="sr-only"> files</span>
          </span>
        </button>
      ))}
    </fieldset>
  );
}
