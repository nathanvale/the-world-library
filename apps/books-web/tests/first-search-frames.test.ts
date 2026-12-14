import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { readFrames } from "./support/frames";
import { firstSearch, librarianTurnMilliseconds } from "./support/frame-world";
import { describeFrames, load, settled, slow } from "./support/frame-run";

type Glide = {
  readonly starts: number;
  readonly ready: number | null;
  readonly done: number | null;
  readonly gaps: readonly (readonly [number, number])[];
  readonly boxTops: readonly (readonly [number, number])[];
  readonly shifts: readonly (readonly [number, number])[];
  readonly submittedAt: number | null;
  readonly animated: readonly string[];
};

declare global {
  interface Window {
    readonly readGlide: () => Glide;
  }
}

function watchGlide() {
  const glideWindow = 400;
  const keyframeFields = new Set([
    "offset",
    "computedOffset",
    "easing",
    "composite",
  ]);
  let starts = 0;
  let ready: number | null = null;
  let done: number | null = null;
  const gaps: [number, number][] = [];
  const boxTops: [number, number][] = [];
  const shifts: [number, number][] = [];
  let submittedAt: number | null = null;
  const animated = new Set<string>();
  document.addEventListener(
    "submit",
    () => {
      submittedAt ??= performance.now();
    },
    { capture: true },
  );
  if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          readonly value: number;
          readonly hadRecentInput: boolean;
        };
        if (!shift.hadRecentInput) shifts.push([shift.startTime, shift.value]);
      }
    }).observe({ type: "layout-shift" });
  }
  const start = Document.prototype.startViewTransition;
  if (typeof start === "function") {
    Object.defineProperty(Document.prototype, "startViewTransition", {
      configurable: true,
      writable: true,
      value: function counted(this: Document, ...given: unknown[]) {
        starts += 1;
        const glide = Reflect.apply(start, this, given) as ViewTransition;
        void glide.ready.then(
          () => {
            ready = performance.now();
          },
          () => undefined,
        );
        void glide.finished.then(() => {
          done = performance.now();
        });
        return glide;
      },
    });
  }
  let last = performance.now();
  const beat = (now: number) => {
    gaps.push([last, now - last]);
    last = now;
    const box = document.querySelector("form.box");
    if (box !== null) boxTops.push([now, box.getBoundingClientRect().top]);
    const gliding = submittedAt !== null && now - submittedAt <= glideWindow;
    for (const running of gliding ? document.getAnimations() : []) {
      if (!(running.effect instanceof KeyframeEffect)) continue;
      for (const frame of running.effect.getKeyframes()) {
        for (const property of Object.keys(frame)) {
          if (!keyframeFields.has(property)) animated.add(property);
        }
      }
    }
    requestAnimationFrame(beat);
  };
  requestAnimationFrame(beat);
  const recorded: Pick<Window, "readGlide"> = {
    readGlide: () => ({
      starts,
      ready,
      done,
      gaps,
      boxTops,
      shifts,
      submittedAt,
      animated: [...animated].sort(),
    }),
  };
  Object.assign(window, recorded);
}

const longestGlideFrame = 50;
const longestResponseFrame = 100;
const compositorOnly = ["opacity", "transform", "translate"];
const longestGlide = 400;
const glideStops = 4;
const longestArrivalFrame = 90;
const endSlack = 4;
const tapWindow = 500;

async function searchFirst(page: Page) {
  await load(page, "/");
  await page.evaluate(watchGlide);
  await page.locator("#message-box").fill(firstSearch);
  await readFrames(page);
  const sentAt = await page.evaluate(() => performance.now());
  await page.locator("button.send").click();
  await page.waitForTimeout(librarianTurnMilliseconds + settled * 2);
  const frames = await readFrames(page);
  const glide = await page.evaluate(() => window.readGlide());
  const session = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  const jump = await page.locator(".jump-to-latest").count();
  return { frames, glide, sentAt, session, jump };
}

function framesOver(
  glide: Glide,
  from: number,
  to: number,
  longest: number,
): number[] {
  return glide.gaps
    .filter(([at, gap]) => at >= from && at + gap <= to && gap > longest)
    .map(([, gap]) => Math.round(gap));
}

function responseFrame(glide: Glide): readonly [number, number] | undefined {
  const { submittedAt } = glide;
  if (submittedAt === null) return undefined;
  return glide.gaps.find(([at]) => at >= submittedAt);
}

function glideFramesOver(glide: Glide, to: number, longest: number): number[] {
  const response = responseFrame(glide);
  if (response === undefined) return [Number.POSITIVE_INFINITY];
  const [respondedAt, responseGap] = response;
  return framesOver(glide, respondedAt + responseGap, to, longest);
}

function boxStops(glide: Glide, from: number, to: number): number {
  const tops = glide.boxTops
    .filter(([at]) => at >= from - 100 && at <= to)
    .map(([, top]) => Math.round(top));
  return new Set(tops).size;
}

describeFrames((run) => {
  test(
    "a first search answers the tap in one frame, then glides the message box down on the compositor with no dropped frame",
    async () => {
      const { glide, sentAt } = await searchFirst(run.page);
      const moveEnd = sentAt + longestGlide;
      const response = responseFrame(glide)?.[1] ?? Number.POSITIVE_INFINITY;
      expect({
        glides: boxStops(glide, sentAt, moveEnd) >= glideStops,
        responds: response <= longestResponseFrame,
        dropped: glideFramesOver(glide, moveEnd, longestGlideFrame),
        layout: glide.animated.filter((name) => !compositorOnly.includes(name)),
      }).toEqual({ glides: true, responds: true, dropped: [], layout: [] });
    },
    slow,
  );

  test(
    "a first search with reduced motion lands the message box at once",
    async () => {
      await run.page.emulateMedia({ reducedMotion: "reduce" });
      const searched = await searchFirst(run.page);
      await run.page.emulateMedia({ reducedMotion: "no-preference" });
      const { glide, sentAt } = searched;
      expect({
        starts: glide.starts,
        glides: boxStops(glide, sentAt, sentAt + longestGlide) >= glideStops,
      }).toEqual({ starts: 0, glides: false });
    },
    slow,
  );

  test(
    "a first search's books arrive without a long frame",
    async () => {
      const { glide, sentAt } = await searchFirst(run.page);
      const after = glide.done ?? sentAt;
      expect(
        framesOver(glide, after, Number.POSITIVE_INFINITY, longestArrivalFrame),
      ).toEqual([]);
    },
    slow,
  );

  test(
    "a first search settles at the end once and nothing leaves the thread",
    async () => {
      const { frames, jump } = await searchFirst(run.page);
      const withBooks = frames.filter((frame) => frame.books > 0);
      const shrunk = frames.filter(
        (frame, index) =>
          index > 0 &&
          frame.page === "chat" &&
          frame.messages < (frames[index - 1]?.messages ?? 0),
      );
      expect({
        books: withBooks.at(-1)?.books ?? 0,
        offEnd: withBooks
          .filter((frame) => (frame.fromEnd ?? 0) > endSlack)
          .map((frame) => frame.fromEnd),
        shrunk: shrunk.map((frame) => frame.messages),
        jump,
      }).toEqual({ books: 6, offEnd: [], shrunk: [], jump: 0 });
    },
    slow,
  );

  test.skipIf(run.engine === "webkit")(
    "a first search shifts nothing once the tap has settled",
    async () => {
      const { glide, sentAt } = await searchFirst(run.page);
      expect(
        glide.shifts
          .filter(([at]) => at > sentAt + tapWindow)
          .map(([, value]) => value),
      ).toEqual([]);
    },
    slow,
  );

  test(
    "a first search reaches the stand-in librarian, never a real one",
    async () => {
      const { session } = await searchFirst(run.page);
      const terminal = join(
        process.env.BOOKS_WEB_FRAMES_LIBRARIAN ?? "",
        `books-frames-${session.slice(0, 8)}.json`,
      );
      expect(existsSync(terminal)).toBe(true);
    },
    slow,
  );
});
