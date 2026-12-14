import { expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { devices } from "./support/frames";
import { chatWithBooks, firstBook } from "./support/frame-world";
import { describeFrames, load, settled, slow, step } from "./support/frame-run";

const swayTime = 3500;

declare global {
  interface Window {
    readonly readMorphTurns: () => string[];
    readonly readLeave: () => { jump: number | null; gaps: number[] };
  }
}

function recordLeave() {
  let live: DOMRect | null = null;
  let captured: DOMRect | null = null;
  let last = 0;
  const gaps: number[] = [];
  const tick = (now: number) => {
    const cover = document.querySelector(".work-book > .cover");
    const gliding = document.documentElement.matches(":active-view-transition");
    if (gliding && last > 0) gaps.push(Math.round(now - last));
    if (cover !== null && !gliding) live = cover.getBoundingClientRect();
    if (cover !== null && gliding && captured === null)
      captured = cover.getBoundingClientRect();
    last = gliding ? now : 0;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readLeave"> = {
    readLeave: () => {
      const from = live;
      const to = captured;
      const jump =
        from === null || to === null
          ? null
          : Math.max(
              Math.abs(from.x - to.x),
              Math.abs(from.y - to.y),
              Math.abs(from.width - to.width),
              Math.abs(from.height - to.height),
            );
      captured = null;
      return { jump, gaps: gaps.splice(0) };
    },
  };
  Object.assign(window, recorded);
}

function recordMorphTurns() {
  const turns = new Set<string>();
  const tick = () => {
    const book = document.querySelector(".work-book");
    if (
      book !== null &&
      document.documentElement.matches(":active-view-transition")
    )
      turns.add(
        [
          getComputedStyle(book).rotate,
          getComputedStyle(book).translate,
          getComputedStyle(book).scale,
        ].join(" "),
      );
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readMorphTurns"> = {
    readMorphTurns: () => {
      const read = [...turns];
      turns.clear();
      return read;
    },
  };
  Object.assign(window, recorded);
}

const settle = 1200;

function sway(page: Page) {
  return page.evaluate(() => {
    const shown = document.querySelector(".work-page");
    const book = document.querySelector(".work-book");
    const living = (shown?.getAnimations({ subtree: true }) ?? []).filter(
      (animation) =>
        animation instanceof CSSAnimation &&
        animation.effect?.getComputedTiming().endTime === Infinity,
    );
    const look = book === null ? null : getComputedStyle(book);
    return {
      alive: shown?.getAttribute("data-alive"),
      motions: living.length,
      states: [...new Set(living.map((animation) => animation.playState))],
      rates: [...new Set(living.map((animation) => animation.playbackRate))],
      turn:
        look === null
          ? null
          : [look.rotate, look.translate, look.scale].join(" "),
    };
  });
}

async function turnsOver(page: Page, milliseconds: number) {
  const turns = new Set<string>();
  for (let waited = 0; waited < milliseconds; waited += 250) {
    turns.add((await sway(page)).turn ?? "");
    await page.waitForTimeout(250);
  }
  return turns.size;
}

describeFrames((run) => {
  test(
    "the book sways only after its cover has glided in",
    async () => {
      await run.page.addInitScript(recordMorphTurns);
      await load(run.page, `/chat/${chatWithBooks}`);
      const title = run.page.locator("section.thread a.title-link").first();
      const there = await step(run.page, () => title.click());
      const arriving = await run.page.evaluate(() => window.readMorphTurns());
      const swaying = await turnsOver(run.page, swayTime);
      expect(there.wrong).toEqual([]);
      expect(arriving).toEqual(["none none none"]);
      expect(swaying).toBeGreaterThan(3);
    },
    slow,
  );

  test(
    "Back glides a swaying cover out from where it is, with no jump and no long frame",
    async () => {
      await run.page.addInitScript(recordLeave);
      await load(run.page, `/chat/${chatWithBooks}`);
      const title = run.page.locator("section.thread a.title-link").first();
      await step(run.page, () => title.click());
      await run.page.waitForTimeout(swayTime);
      await run.page.evaluate(() => window.readLeave());
      const back = await step(run.page, () => run.page.goBack());
      const leave = await run.page.evaluate(() => window.readLeave());
      const [, ...gliding] = leave.gaps;
      expect(back.wrong).toEqual([]);
      expect({
        jump: leave.jump !== null && leave.jump <= 1,
        glided: gliding.length > 5,
        longest: Math.max(0, ...gliding) <= 34,
      }).toEqual({ jump: true, glided: true, longest: true });
    },
    slow,
  );

  test(
    "the sway only turns, lifts and fades, costs no long frame and moves no layout",
    async () => {
      await load(run.page, `/works/${firstBook}`);
      await run.page.waitForTimeout(swayTime);
      const cost = await run.page.evaluate(
        (watch) =>
          new Promise<{ long: number[]; shift: number }>((resolve) => {
            const long: number[] = [];
            let shift = 0;
            const observers: PerformanceObserver[] = [];
            const types = PerformanceObserver.supportedEntryTypes;
            if (types.includes("long-animation-frame")) {
              const frames = new PerformanceObserver((list) => {
                for (const entry of list.getEntries())
                  long.push(Math.round(entry.duration));
              });
              frames.observe({ type: "long-animation-frame" });
              observers.push(frames);
            }
            if (types.includes("layout-shift")) {
              const shifts = new PerformanceObserver((list) => {
                for (const entry of list.getEntries())
                  shift += Number(Reflect.get(entry, "value"));
              });
              shifts.observe({ type: "layout-shift" });
              observers.push(shifts);
            }
            setTimeout(() => {
              for (const observer of observers) observer.disconnect();
              resolve({ long, shift });
            }, watch);
          }),
        swayTime * 2,
      );
      const moved = await run.page.evaluate(() =>
        (
          document
            .querySelector(".work-page")
            ?.getAnimations({ subtree: true }) ?? []
        )
          .filter(
            (animation) =>
              animation.effect?.getComputedTiming().endTime === Infinity,
          )
          .flatMap((animation) =>
            animation.effect instanceof KeyframeEffect
              ? animation.effect
                  .getKeyframes()
                  .flatMap((frame) =>
                    Object.keys(frame).filter(
                      (key) =>
                        ![
                          "offset",
                          "computedOffset",
                          "easing",
                          "composite",
                        ].includes(key),
                    ),
                  )
              : [],
          ),
      );
      expect(cost).toEqual({ long: [], shift: 0 });
      expect([...new Set(moved)].sort()).toEqual([
        "opacity",
        "rotate",
        "scale",
        "translate",
      ]);
      expect((await sway(run.page)).states).toEqual(["running"]);
    },
    slow,
  );

  test(
    "the sway rests while the page is hidden and carries on when it shows",
    async () => {
      await load(run.page, `/works/${firstBook}`);
      const shown = await sway(run.page);
      const seen = (hidden: boolean) =>
        run.page.evaluate((now) => {
          Object.defineProperty(document, "hidden", {
            configurable: true,
            get: () => now,
          });
          document.dispatchEvent(new Event("visibilitychange"));
        }, hidden);
      await seen(true);
      await run.page.waitForTimeout(100);
      const hidden = await sway(run.page);
      await seen(false);
      await run.page.waitForTimeout(100);
      const back = await sway(run.page);
      expect(
        [shown, hidden, back].map(({ alive, states }) => ({ alive, states })),
      ).toEqual([
        { alive: "swaying", states: ["running"] },
        { alive: "resting", states: ["paused"] },
        { alive: "swaying", states: ["running"] },
      ]);
    },
    slow,
  );

  test(
    "a tap on the book settles it still, and another sets it swaying again",
    async () => {
      await load(run.page, `/works/${firstBook}`);
      const hold = run.page.getByRole("button", {
        name: "Hold the book still",
      });
      const before = await sway(run.page);
      await hold.click();
      const settling = await sway(run.page);
      await run.page.waitForTimeout(settle);
      const held = await sway(run.page);
      const still = await turnsOver(run.page, swayTime / 2);
      const pressed = await hold.getAttribute("aria-pressed");
      await hold.click();
      await run.page.waitForTimeout(settle);
      const again = await sway(run.page);
      const moving = await turnsOver(run.page, swayTime / 2);
      expect({
        rates: [before.rates, held.rates, again.rates],
        settled: settling.rates.every((rate) => rate > 0),
        still,
        moving: moving > 3,
        pressed,
      }).toEqual({
        rates: [[1], [0], [1]],
        settled: true,
        still: 1,
        moving: true,
        pressed: "true",
      });
    },
    slow,
  );

  test(
    "the cover turns at least four degrees within eight seconds, so the motion is easy to see",
    async () => {
      await load(run.page, `/works/${firstBook}`);
      await run.page.waitForTimeout(settled);
      const widest = await run.page.evaluate(
        () =>
          new Promise<number>((done) => {
            const book = document.querySelector(".work-book");
            let most = 0;
            const look = setInterval(() => {
              if (book === null) return;
              const angle = /(-?[\d.]+)deg/.exec(getComputedStyle(book).rotate);
              if (angle !== null)
                most = Math.max(most, Math.abs(Number(angle[1])));
            }, 50);
            setTimeout(() => {
              clearInterval(look);
              done(most);
            }, 8000);
          }),
      );
      expect(widest).toBeGreaterThanOrEqual(4);
    },
    slow,
  );

  test(
    "a reader who asks for less motion sees a still book",
    async () => {
      const still = await run.browser.newContext({
        ...devices[run.device],
        reducedMotion: "reduce",
      });
      const quiet = await still.newPage();
      await quiet.goto(`${run.world.base}/works/${firstBook}`);
      await quiet.waitForTimeout(settled);
      const turns = await turnsOver(quiet, swayTime);
      const now = await sway(quiet);
      const hold = await quiet
        .getByRole("button", { name: "Hold the book still" })
        .count();
      await still.close();
      expect({ turns, motions: now.motions, turn: now.turn, hold }).toEqual({
        turns: 1,
        motions: 0,
        turn: "none none none",
        hold: 0,
      });
    },
    slow,
  );
});
