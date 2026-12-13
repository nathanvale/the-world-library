import { expect, test } from "bun:test";
import type { Page } from "playwright-core";
import {
  chatWithManyBooks,
  emptyBooks,
  manyBooks,
} from "./support/frame-world";
import { describeFrames, load, settled, slow, step } from "./support/frame-run";

type Moved = { readonly at: number; readonly top: number };

declare global {
  interface Window {
    readonly readShifts: () => {
      readonly late: number;
      readonly moved: readonly Moved[];
      readonly longestScript: number;
    };
  }
}

function watchShifts() {
  const tapped = performance.now();
  let late = 0;
  let longestScript = 0;
  const moved: Moved[] = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const shift = entry as PerformanceEntry & {
        readonly hadRecentInput: boolean;
        readonly value: number;
      };
      if (!shift.hadRecentInput && entry.startTime > tapped) {
        late += shift.value;
      }
    }
  }).observe({ type: "layout-shift", buffered: true });
  if (
    PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")
  ) {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.startTime <= tapped) continue;
        const scripts = Reflect.get(entry, "scripts") as readonly {
          readonly duration: number;
        }[];
        for (const script of scripts) {
          longestScript = Math.max(longestScript, script.duration);
        }
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  }
  const tick = () => {
    const thread = document.querySelector("section.thread");
    const below = [...document.querySelectorAll("section.thread .said")].at(-1);
    if (thread !== null && below !== undefined) {
      const top = Math.round(
        below.getBoundingClientRect().top -
          thread.getBoundingClientRect().top +
          thread.scrollTop,
      );
      if (moved.at(-1)?.top !== top) {
        moved.push({ at: Math.round(performance.now() - tapped), top });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readShifts"> = {
    readShifts: () => ({ late, moved, longestScript }),
  };
  Object.assign(window, recorded);
}

const tapWindow = 500;
const oneFrame = 16;

async function showMore(page: Page) {
  const more = page.locator("section.thread button.show-books");
  await more.scrollIntoViewIfNeeded();
  await page.waitForTimeout(settled / 3);
  await page.evaluate(watchShifts);
  await more.click();
}

function chip(page: Page, name: string) {
  return page.locator(".dock .filter-chip").filter({ hasText: name });
}

async function openFromManyBooks(
  run: {
    readonly page: Page;
    readonly world: { readonly enrichManyBooks: () => void };
  },
  filtered = false,
) {
  await load(run.page, `/chat/${chatWithManyBooks}`);
  run.world.enrichManyBooks();
  if (filtered) await step(run.page, () => chip(run.page, "PDF").click());
  await showMore(run.page);
  const card = run.page
    .locator("section.thread li.book")
    .nth(filtered ? filteredOpenedIndex : openedIndex);
  await card.evaluate((shown) => {
    shown.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await run.page.waitForTimeout(settled);
  const placeOf = () =>
    card.evaluate((shown) => {
      const thread = shown.closest("section.thread");
      return Math.round(
        shown.getBoundingClientRect().top -
          (thread?.getBoundingClientRect().top ?? 0),
      );
    });
  const before = await placeOf();
  await step(run.page, () => card.locator("a.title-link").click());
  const back = await step(run.page, () => run.page.goBack());
  const more = await run.page
    .locator("section.thread button.show-books")
    .count();
  const pdf = await chip(run.page, "PDF").getAttribute("aria-pressed");
  return { before, back, more, pdf, after: await placeOf() };
}

function addressOf(page: Page): string {
  const { pathname, search } = new URL(page.url());
  return `${pathname}${search}`;
}

async function reloaded(page: Page) {
  const loaded = await load(page, addressOf(page));
  const served = await page.evaluate(async () => {
    const seen = (from: Document) =>
      JSON.stringify({
        headings: [...from.querySelectorAll("h1, h2")].map((heading) =>
          heading.textContent?.trim(),
        ),
        more: from.querySelectorAll("section.thread button.show-books").length,
        hidden: from.querySelectorAll(".more-books[hidden]").length,
        pressed: [...from.querySelectorAll(".dock .filter-chip")].map(
          (chosen) => chosen.getAttribute("aria-pressed"),
        ),
      });
    const raw = new DOMParser().parseFromString(
      await (await fetch(location.href)).text(),
      "text/html",
    );
    return seen(raw) === seen(document);
  });
  const more = await page.locator("section.thread button.show-books").count();
  const pdf = await chip(page, "PDF").getAttribute("aria-pressed");
  return { wrong: loaded.wrong, books: loaded.end.books, more, pdf, served };
}

async function gapsOf(page: Page, indexes: readonly number[]) {
  return page.evaluate(
    (chosen) =>
      chosen.map((index) => {
        const card = document.querySelectorAll("section.thread li.book")[index];
        const slot = card?.querySelector(".enrichment");
        return Math.round(slot?.getBoundingClientRect().height ?? -1);
      }),
    indexes,
  );
}

const openedIndex = 12;
const filteredOpenedIndex = 9;
const epubWorks = 18;
const firstShown = 6;

describeFrames((run) => {
  test(
    "Back to a list shown in full paints the chat in its first frame",
    async () => {
      const opened = await openFromManyBooks(run);
      expect(opened.back.wrong).toEqual([]);
      expect(opened.back.end.page).toBe("chat");
    },
    slow,
  );

  test(
    "Back to a list shown in full keeps it open and lands on the book you opened",
    async () => {
      const opened = await openFromManyBooks(run);
      expect({
        books: opened.back.end.books,
        more: opened.more,
        place: opened.after,
      }).toEqual({ books: manyBooks, more: 0, place: opened.before });
    },
    slow,
  );

  test(
    "Back to a filtered list shown in full keeps the filter, the list and the book you opened",
    async () => {
      const opened = await openFromManyBooks(run, true);
      expect({
        wrong: opened.back.wrong,
        books: opened.back.end.books,
        more: opened.more,
        pdf: opened.pdf,
        place: opened.after,
      }).toEqual({
        wrong: [],
        books: epubWorks,
        more: 0,
        pdf: "false",
        place: opened.before,
      });
    },
    slow,
  );

  test(
    "a reload keeps a list shown in full open, straight from the server",
    async () => {
      await load(run.page, `/chat/${chatWithManyBooks}`);
      run.world.enrichManyBooks();
      await step(run.page, () =>
        run.page.locator("section.thread button.show-books").click(),
      );
      expect(await reloaded(run.page)).toEqual({
        wrong: [],
        books: manyBooks,
        more: 0,
        pdf: "true",
        served: true,
      });
    },
    slow,
  );

  test(
    "a reload keeps the chosen filter, straight from the server",
    async () => {
      await load(run.page, `/chat/${chatWithManyBooks}`);
      await step(run.page, () => chip(run.page, "PDF").click());
      expect(await reloaded(run.page)).toEqual({
        wrong: [],
        books: firstShown,
        more: 1,
        pdf: "false",
        served: true,
      });
    },
    slow,
  );

  test(
    "a reload keeps a filtered list shown in full, straight from the server",
    async () => {
      await load(run.page, `/chat/${chatWithManyBooks}`);
      await step(run.page, () => chip(run.page, "PDF").click());
      await step(run.page, () =>
        run.page.locator("section.thread button.show-books").click(),
      );
      expect(await reloaded(run.page)).toEqual({
        wrong: [],
        books: epubWorks,
        more: 0,
        pdf: "false",
        served: true,
      });
    },
    slow,
  );

  test(
    "a book with no rating or description leaves no gap once it is known",
    async () => {
      await load(run.page, `/chat/${chatWithManyBooks}`);
      run.world.enrichManyBooks();
      await showMore(run.page);
      await run.page
        .locator("section.thread li.book")
        .nth(emptyBooks.at(-1) ?? 0)
        .scrollIntoViewIfNeeded();
      await run.page.waitForTimeout(settled);
      expect(await gapsOf(run.page, emptyBooks)).toEqual(
        emptyBooks.map(() => 0),
      );
    },
    slow,
  );

  test(
    "a reload with a filter chosen paints only its finished page",
    async () => {
      await load(run.page, `/chat/${chatWithManyBooks}`);
      await step(run.page, () => chip(run.page, "PDF").click());
      const loaded = await load(run.page, `/chat/${chatWithManyBooks}`);
      expect(loaded.wrong).toEqual([]);
    },
    slow,
  );

  test(
    "tapping a filter chip moves nothing after the tap",
    async () => {
      await load(run.page, `/chat/${chatWithManyBooks}`);
      run.world.enrichManyBooks();
      await run.page.evaluate(watchShifts);
      await chip(run.page, "PDF").click();
      await run.page.waitForTimeout(settled * 2);
      const shifts = await run.page.evaluate(() => window.readShifts());
      expect({
        late: shifts.late,
        movedLate: shifts.moved.filter((moved) => moved.at > tapWindow),
      }).toEqual({ late: 0, movedLate: [] });
    },
    slow,
  );

  test(
    "a reload after scrolling deep into a list shown in full paints only its finished page",
    async () => {
      await openFromManyBooks(run);
      const loaded = await load(run.page, `/chat/${chatWithManyBooks}`);
      expect(loaded.wrong).toEqual([]);
      expect(loaded.end.page).toBe("chat");
    },
    slow,
  );

  test(
    "showing more books moves nothing after the tap and runs no script longer than a frame",
    async () => {
      const slowReads = Promise.withResolvers<undefined>();
      await run.page.route("**/_serverFn/**", async (route) => {
        if (route.request().postData()?.includes("editions") === true) {
          await slowReads.promise;
        }
        await route.fallback();
      });
      await load(run.page, `/chat/${chatWithManyBooks}`);
      run.world.enrichManyBooks();
      await showMore(run.page);
      await run.page.waitForTimeout(tapWindow * 2);
      slowReads.resolve(undefined);
      await run.page.waitForTimeout(settled);
      await run.page.unroute("**/_serverFn/**");
      const shifts = await run.page.evaluate(() => window.readShifts());
      const books = await run.page
        .locator("section.thread li.book:visible")
        .count();
      expect({
        books,
        late: shifts.late,
        movedLate: shifts.moved.filter((moved) => moved.at > tapWindow),
        longScript: shifts.longestScript > oneFrame ? shifts.longestScript : 0,
      }).toEqual({ books: manyBooks, late: 0, movedLate: [], longScript: 0 });
    },
    slow,
  );
});
