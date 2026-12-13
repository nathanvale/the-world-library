import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "./chat-thread";

type RevealPace = {
  readonly shown: number;
  readonly rate: number;
  readonly at: number;
};

const revealRule = {
  slowest: 45,
  catchUpMilliseconds: 700,
  rateEaseMilliseconds: 250,
  endMilliseconds: 1200,
  frameMilliseconds: 16,
  blockLength: 160,
} as const;

export function newStreamTiming(at: number): RevealPace {
  return { shown: 0, rate: 0, at };
}

function drainRate(behind: number, now: number, endedAt: number | null) {
  if (endedAt === null) return 0;
  const left = Math.max(
    revealRule.frameMilliseconds,
    endedAt + revealRule.endMilliseconds - now,
  );
  return (behind * 1000) / left;
}

export function followStream(
  pace: RevealPace,
  arrived: number,
  now: number,
  endedAt: number | null,
): RevealPace {
  const elapsed = Math.max(0, now - pace.at);
  const behind = arrived - pace.shown;
  if (behind <= 0) return { shown: arrived, rate: 0, at: now };
  const wanted =
    revealRule.slowest + (behind * 1000) / revealRule.catchUpMilliseconds;
  const eased =
    pace.rate +
    (wanted - pace.rate) *
      Math.min(1, elapsed / revealRule.rateEaseMilliseconds);
  const rate = Math.max(
    eased,
    revealRule.slowest,
    drainRate(behind, now, endedAt),
  );
  return {
    shown: Math.min(arrived, pace.shown + (rate * elapsed) / 1000),
    rate,
    at: now,
  };
}

type Span = { readonly start: number; readonly end: number };

const emphasisPattern = /\*\*[^*\n]+\*\*|\*[^*\n]+\*/g;
const wordCharacter = /[\p{L}\p{N}]/u;

function emphasisSpans(text: string): Span[] {
  return [...text.matchAll(emphasisPattern)].map((found) => ({
    start: found.index,
    end: found.index + found[0].length,
  }));
}

function standsAlone(text: string, start: number, end: number): boolean {
  return (
    !wordCharacter.test(text.charAt(start - 1)) &&
    !wordCharacter.test(text.charAt(end))
  );
}

function titleSpans(text: string, titles: readonly string[]): Span[] {
  const lower = text.toLowerCase();
  const spans: Span[] = [];
  for (const title of titles) {
    if (title.length === 0) continue;
    let start = lower.indexOf(title);
    while (start >= 0) {
      const end = start + title.length;
      if (standsAlone(lower, start, end)) spans.push({ start, end });
      start = lower.indexOf(title, start + 1);
    }
  }
  return spans;
}

function insideSpan(spans: readonly Span[], at: number): boolean {
  return spans.some((span) => span.start < at && at < span.end);
}

function revealCuts(
  text: string,
  titles: readonly string[],
): readonly number[] {
  const spans = [...emphasisSpans(text), ...titleSpans(text, titles)];
  const cuts: number[] = [];
  for (let at = 1; at < text.length; at += 1) {
    const endsWord =
      /\s/.test(text.charAt(at)) && !/\s/.test(text.charAt(at - 1));
    if (endsWord && !insideSpan(spans, at)) cuts.push(at);
  }
  if (text.length > 0) cuts.push(text.length);
  return cuts;
}

function cutBefore(cuts: readonly number[], shown: number): number {
  let low = 0;
  let high = cuts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((cuts[middle] ?? 0) <= shown) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? 0 : (cuts[low - 1] ?? 0);
}

export function wordStream(
  text: string,
  titles: readonly string[],
): { readonly cuts: readonly number[]; readonly blocks: readonly number[] } {
  const cuts = revealCuts(text, titles);
  return { cuts, blocks: revealBlocks(cuts) };
}

function revealBlocks(cuts: readonly number[]): readonly number[] {
  const blocks: number[] = [];
  let last = 0;
  for (const cut of cuts) {
    if (cut - last >= revealRule.blockLength) {
      blocks.push(cut);
      last = cut;
    }
  }
  return blocks;
}

type RevealShown = {
  readonly count: number;
  readonly cut: number | null;
};

const allShown: RevealShown = {
  count: Number.POSITIVE_INFINITY,
  cut: null,
};

function revealedLength(message: ChatMessage): number {
  return message.kind === "said" ? message.text.length : 0;
}

function arrivedLength(fresh: readonly ChatMessage[]): number {
  return fresh.reduce((total, message) => total + revealedLength(message), 0);
}

export function streamView(
  fresh: readonly ChatMessage[],
  shown: number,
  cutsOf: (message: ChatMessage) => readonly number[],
): RevealShown {
  let offset = 0;
  for (const [index, message] of fresh.entries()) {
    const length = revealedLength(message);
    if (offset + length <= shown) {
      offset += length;
      continue;
    }
    const cut = cutBefore(cutsOf(message), shown - offset);
    return cut === 0 ? { count: index, cut: null } : { count: index + 1, cut };
  }
  return { count: fresh.length, cut: null };
}

type RevealClock = {
  readonly now: () => number;
  readonly frame: (run: () => void) => () => void;
  readonly still: () => boolean;
};

const browserClock: RevealClock = {
  now: () => performance.now(),
  frame: (run) => {
    const id = window.requestAnimationFrame(run);
    return () => {
      window.cancelAnimationFrame(id);
    };
  },
  still: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
};

type RevealedText = {
  readonly text: string;
  readonly cuts: readonly number[];
  readonly blocks: readonly number[];
};

type ReplyReveal = {
  readonly shown: RevealShown;
  readonly fresh: ReadonlyMap<string, number>;
  readonly paced: ReadonlySet<string>;
  readonly textOf: (message: ChatMessage) => RevealedText;
};

function sameShown(a: RevealShown, b: RevealShown): boolean {
  return a.count === b.count && a.cut === b.cut;
}

type RevealSeen = {
  readonly place: string;
  readonly known: ReadonlySet<string>;
  readonly shown: number;
};

function seenAt(place: string, messages: readonly ChatMessage[]): RevealSeen {
  return { place, known: new Set(messages.map(({ id }) => id)), shown: 0 };
}

function withKnown(
  seen: RevealSeen,
  messages: readonly ChatMessage[],
): RevealSeen {
  return {
    ...seen,
    known: new Set([...seen.known, ...messages.map(({ id }) => id)]),
    shown: 0,
  };
}

const revealedTexts = new Map<string, RevealedText>();

function revealedText(
  message: ChatMessage,
  titlesOf: (message: ChatMessage) => readonly string[],
): RevealedText {
  const text = message.kind === "said" ? message.text : "";
  const kept = revealedTexts.get(message.id);
  if (kept?.text === text) return kept;
  const made = { text, ...wordStream(text, titlesOf(message)) };
  revealedTexts.set(message.id, made);
  return made;
}

export function useStreamTiming(
  messages: readonly ChatMessage[],
  place: string,
  ended: boolean,
  titlesOf: (message: ChatMessage) => readonly string[],
  clock: RevealClock = browserClock,
): ReplyReveal {
  const [stored, setSeen] = useState(() => seenAt(place, messages));
  const [paced, setPaced] = useState<ReadonlySet<string>>(() => new Set());
  const seen = stored.place === place ? stored : seenAt(place, messages);
  if (seen !== stored) setSeen(seen);
  const unseen = messages.filter((message) => !seen.known.has(message.id));
  const atOnce =
    unseen.length > 0 &&
    (unseen.some((message) => message.kind === "asked") || clock.still());
  const fresh = atOnce ? [] : unseen;
  const pace = useRef<RevealPace | null>(null);
  const endedAt = useRef<number | null>(null);
  const latest = useRef(fresh);

  const textOf = (message: ChatMessage) => revealedText(message, titlesOf);
  const cutsOf = (message: ChatMessage) => textOf(message).cuts;

  const arrived = arrivedLength(fresh);
  const shown =
    fresh.length === 0 ? allShown : streamView(fresh, seen.shown, cutsOf);

  useEffect(() => {
    if (atOnce && unseen.length > 0) {
      setSeen((now) => withKnown(now, unseen));
    }
  });

  useEffect(() => {
    latest.current = fresh;
  });

  useEffect(() => {
    endedAt.current = ended ? clock.now() : null;
  }, [ended]);

  useEffect(() => {
    if (latest.current.length === 0) {
      pace.current = null;
      return;
    }
    let cancel = () => {};
    let lastShown = streamView(
      latest.current,
      pace.current?.shown ?? 0,
      cutsOf,
    );
    const run = () => {
      const now = clock.now();
      const current = latest.current;
      const total = arrivedLength(current);
      pace.current = followStream(
        pace.current ?? newStreamTiming(now),
        total,
        now,
        endedAt.current,
      );
      if (pace.current.shown >= total) {
        pace.current = null;
        setPaced((all) => new Set([...all, ...saidIds(current)]));
        setSeen((now) => withKnown(now, current));
        return;
      }
      const reached = pace.current.shown;
      const next = streamView(current, reached, cutsOf);
      if (!sameShown(next, lastShown)) {
        lastShown = next;
        setSeen((now) => ({ ...now, shown: reached }));
      }
      cancel = clock.frame(run);
    };
    pace.current ??= newStreamTiming(clock.now());
    cancel = clock.frame(run);
    return () => {
      cancel();
    };
  }, [fresh.length, arrived, ended, place]);

  return {
    shown,
    fresh: new Map(fresh.map((message, index) => [message.id, index])),
    paced,
    textOf,
  };
}

function saidIds(messages: readonly ChatMessage[]): string[] {
  return messages
    .filter((message) => message.kind === "said")
    .map(({ id }) => id);
}
