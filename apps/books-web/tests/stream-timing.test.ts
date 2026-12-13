import { describe, expect, test } from "bun:test";
import type { ChatMessage } from "../src/chat-thread";
import {
  followStream,
  newStreamTiming,
  streamView,
  wordStream,
} from "../src/stream-timing";

const rerun = "rerun: bun test apps/books-web/tests/stream-timing.test.ts";

const frame = 1000 / 60;
const endMilliseconds = 1200;
const blockLength = 160;
const cutsOf = (text: string, titles: readonly string[] = []) =>
  wordStream(text, titles).cuts;

type Arrival = { readonly at: number; readonly arrived: number };

type Run = {
  readonly shownAt: (at: number) => number;
  readonly behindAtArrivals: readonly number[];
  readonly largestFrame: number;
  readonly doneAt: number;
};

function replay(arrivals: readonly Arrival[], endedAt: number | null): Run {
  let pace = newStreamTiming(0);
  const shown: number[] = [];
  const behindAtArrivals: number[] = [];
  let largestFrame = 0;
  let doneAt = Number.POSITIVE_INFINITY;
  let arrived = 0;
  const last = arrivals.at(-1)?.arrived ?? 0;
  for (let step = 0; step * frame < 60_000; step += 1) {
    const now = step * frame;
    const reached = arrivals.filter((arrival) => arrival.at <= now).at(-1);
    if (reached !== undefined && reached.arrived !== arrived) {
      behindAtArrivals.push(arrived - pace.shown);
      arrived = reached.arrived;
    }
    const before = pace.shown;
    const ended = endedAt !== null && now >= endedAt ? endedAt : null;
    pace = followStream(pace, arrived, now, ended);
    largestFrame = Math.max(largestFrame, pace.shown - before);
    shown.push(pace.shown);
    if (pace.shown >= last && now >= (arrivals.at(-1)?.at ?? 0)) {
      doneAt = now;
      break;
    }
  }
  return {
    shownAt: (at) =>
      shown[Math.min(shown.length - 1, Math.floor(at / frame))] ?? 0,
    behindAtArrivals,
    largestFrame,
    doneAt,
  };
}

const longReply: readonly Arrival[] = [380, 420, 260, 510, 340, 450].map(
  (_, index, all) => ({
    at: 1500 + index * 1500,
    arrived: all.slice(0, index + 1).reduce((sum, each) => sum + each, 0),
  }),
);

describe("reveal pace", () => {
  test(`a whole paragraph eases in over frames, never in one jump (${rerun})`, () => {
    const run = replay([{ at: 500, arrived: 517 }], null);
    expect(run.shownAt(500 + frame * 2)).toBeLessThan(40);
    expect(run.largestFrame).toBeLessThan(15);
    expect(run.shownAt(1500)).toBeGreaterThan(300);
  });

  test(`a long reply never falls further behind as paragraphs arrive (${rerun})`, () => {
    const run = replay(longReply, null);
    const [, ...later] = run.behindAtArrivals;
    for (const behind of later) expect(behind).toBeLessThan(60);
  });

  test(`the reveal finishes soon after the stream ends (${rerun})`, () => {
    const endedAt = 4000;
    const run = replay([{ at: 4000, arrived: 2400 }], endedAt);
    expect(run.doneAt).toBeLessThanOrEqual(endedAt + endMilliseconds + frame);
  });

  test(`a long gap between frames catches up at once instead of lagging (${rerun})`, () => {
    const pace = followStream(newStreamTiming(0), 500, 10_000, null);
    expect(pace.shown).toBe(500);
  });

  test(`nothing is shown past what has arrived (${rerun})`, () => {
    let pace = newStreamTiming(0);
    for (let now = 0; now < 3000; now += frame) {
      pace = followStream(pace, 120, now, null);
      expect(pace.shown).toBeLessThanOrEqual(120);
    }
    expect(pace.shown).toBe(120);
  });
});

describe("reveal cuts", () => {
  test(`cuts land at word ends only (${rerun})`, () => {
    const text = "I found four books.";
    const cuts = cutsOf(text);
    expect(cuts.map((cut) => text.slice(0, cut))).toEqual([
      "I",
      "I found",
      "I found four",
      "I found four books.",
    ]);
  });

  test(`a cut never splits bold, italic or a linked title (${rerun})`, () => {
    const text = "Try **Cloud Street** or *The Rider* by Rivers of Salt today";
    const cuts = cutsOf(text, ["rivers of salt"]);
    const shown = cuts.map((cut) => text.slice(0, cut));
    expect(shown).toContain("Try **Cloud Street**");
    expect(shown).toContain("Try **Cloud Street** or *The Rider*");
    for (const each of shown) {
      expect(each.split("**").length % 2).toBe(1);
      expect(each.endsWith("Rivers") || each.endsWith("Rivers of")).toBe(false);
      expect(each.endsWith("*The")).toBe(false);
    }
  });

  test(`settled blocks are long enough to keep each frame's work small (${rerun})`, () => {
    const text = "word ".repeat(200).trim();
    const { blocks } = wordStream(text, []);
    let last = 0;
    for (const block of blocks) {
      expect(block - last).toBeGreaterThanOrEqual(blockLength);
      expect(block - last).toBeLessThan(blockLength + 6);
      last = block;
    }
  });
});

const said = (id: string, text: string): ChatMessage => ({
  kind: "said",
  id,
  text,
});

const books: ChatMessage = {
  kind: "books",
  id: "books",
  search: { query: "salt", total: 0, books: [] },
};

describe("reveal shown", () => {
  const fresh = [said("one", "I looked for you."), books, said("two", "Here.")];
  const wordsOf = (message: ChatMessage) =>
    message.kind === "said" ? cutsOf(message.text) : [];

  test(`nothing shows before the first word is due (${rerun})`, () => {
    expect(streamView(fresh, 0.5, wordsOf)).toEqual({ count: 0, cut: null });
  });

  test(`a partly shown reply cuts at a word end (${rerun})`, () => {
    expect(streamView(fresh, 9, wordsOf)).toEqual({ count: 1, cut: 8 });
  });

  test(`a book card waits for the words before it, then shows whole (${rerun})`, () => {
    expect(streamView(fresh, 16, wordsOf).count).toBe(1);
    expect(streamView(fresh, 17, wordsOf)).toEqual({ count: 2, cut: null });
  });

  test(`everything shows once the pace reaches the end (${rerun})`, () => {
    expect(streamView(fresh, 22, wordsOf)).toEqual({ count: 3, cut: null });
  });
});

describe("reveal in a chat", () => {
  const replyText = "One two three four five six seven eight nine ten. ".repeat(
    6,
  );
  const asked: ChatMessage = { kind: "asked", id: "asked-1", text: "Hi" };
  const said: ChatMessage = { kind: "said", id: "said-1", text: replyText };
  const askedAgain: ChatMessage = {
    kind: "asked",
    id: "asked-2",
    text: "More",
  };

  function testClock() {
    let now = 0;
    let waiting: (() => void)[] = [];
    return {
      clock: {
        now: () => now,
        frame: (run: () => void) => {
          waiting.push(run);
          return () => {
            waiting = waiting.filter((each) => each !== run);
          };
        },
        still: () => false,
      },
      tick: () => {
        now += frame;
        const due = waiting;
        waiting = [];
        for (const run of due) run();
      },
    };
  }

  test(`a render React throws away neither restarts nor skips the reveal (${rerun})`, async () => {
    const { startView } = await import("./support/view-world");
    const { useStreamTiming } = await import("../src/stream-timing");
    const { createElement, Suspense, startTransition, use, useLayoutEffect } =
      await import("react");
    const { clock, tick } = testClock();
    const cuts: (number | null)[] = [];
    function Reveal(props: { readonly messages: readonly ChatMessage[] }) {
      const reveal = useStreamTiming(
        props.messages,
        "chat",
        false,
        () => [],
        clock,
      );
      useLayoutEffect(() => {
        cuts.push(reveal.shown.cut);
      });
      return null;
    }
    const never = new Promise<never>(() => {});
    function Waits(): null {
      use(never);
      return null;
    }
    function Chat(props: {
      readonly messages: readonly ChatMessage[];
      readonly waits: boolean;
    }) {
      return createElement(
        Suspense,
        { fallback: null },
        createElement(Reveal, { messages: props.messages }),
        props.waits ? createElement(Waits) : null,
      );
    }
    const view = startView();
    await view.show(createElement(Chat, { messages: [asked], waits: false }));
    await view.show(
      createElement(Chat, { messages: [asked, said], waits: false }),
    );
    for (let step = 0; step < 20; step += 1) await view.act(tick);
    const before = cuts.at(-1) ?? 0;
    await view.act(() => {
      startTransition(() => {
        view.show(
          createElement(Chat, {
            messages: [asked, said, askedAgain],
            waits: true,
          }),
        );
      });
    });
    for (let step = 0; step < 3; step += 1) await view.act(tick);
    const after = cuts.at(-1);
    await view.stop();
    expect(before).toBeGreaterThan(0);
    expect(after).not.toBeNull();
    expect(after ?? 0).toBeGreaterThanOrEqual(before);
    expect(after ?? 0).toBeLessThan(replyText.length);
  });
});
