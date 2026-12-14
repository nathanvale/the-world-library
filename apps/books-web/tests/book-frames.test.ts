import { expect, test } from "bun:test";
import {
  countTransitions,
  devices,
  recordFrames,
  recordGlides,
} from "./support/frames";
import { chatWithBooks, firstBook, longBook } from "./support/frame-world";
import { describeFrames, load, settled, slow, step } from "./support/frame-run";

const cutStreamOnLeaving = "Stream processing error: AbortError";

describeFrames((run) => {
  test(
    "a book page paints only its finished page while it loads",
    async () => {
      const loaded = await load(run.page, `/works/${firstBook}`);
      expect(loaded.wrong).toEqual([]);
      expect(loaded.end.page).toBe("book");
    },
    slow,
  );

  test(
    "a book page shows its shown title and keeps the full title",
    async () => {
      await load(run.page, `/works/${firstBook}`);
      const shown = await run.page.evaluate(() => ({
        heading: document.querySelector("h1")?.textContent,
        tab: document.title,
        full: [...document.querySelectorAll(".work-details > div")]
          .find(
            (fact) => fact.querySelector("dt")?.textContent === "Full title",
          )
          ?.querySelector("dd")?.textContent,
      }));
      expect(shown).toEqual({
        heading: "The Garden Year Planting a Small Patch Through Four Seasons",
        tab: "The Garden Year · Bestie Books",
        full: "THE GARDEN YEAR: Planting a Small Patch Through Four Seasons",
      });
    },
    slow,
  );

  test(
    "More and Less on a long description leave the cover and the title in place",
    async () => {
      await load(run.page, `/works/${longBook}`);
      const where = () =>
        run.page.evaluate(() => {
          return ["#work-title", ".work-book > .cover"].map((selector) => {
            const box = document
              .querySelector(selector)
              ?.getBoundingClientRect();
            return box === undefined
              ? null
              : [box.x, box.y + window.scrollY, box.width, box.height].map(
                  Math.round,
                );
          });
        });
      const inView = () => run.page.evaluate(() => window.scrollY);
      await run.page.evaluate(() => {
        for (const animation of document.getAnimations()) animation.pause();
      });
      await run.page.waitForTimeout(100);
      const toggle = run.page.locator(".work-page .description-more");
      const before = await where();
      const scrolledBefore = await inView();
      await toggle.click();
      await run.page.waitForTimeout(300);
      const open = await where();
      const scrolledOpen = await inView();
      const grew = await run.page.evaluate(
        () => document.documentElement.scrollHeight > window.innerHeight,
      );
      await toggle.click();
      await run.page.waitForTimeout(300);
      const closed = await where();
      expect({ open, closed, scrolledOpen, grew }).toEqual({
        open: before,
        closed: before,
        scrolledOpen: scrolledBefore,
        grew: true,
      });
    },
    slow,
  );

  test(
    "every book page motion that runs past five seconds stops when the reader holds the book",
    async () => {
      await load(run.page, `/works/${firstBook}`);
      const moving = await run.page.evaluate(() => {
        const endless = document
          .getAnimations()
          .filter(
            (animation) =>
              Number(animation.effect?.getComputedTiming().endTime ?? 0) > 5000,
          );
        Reflect.set(window, "endless", endless);
        return endless.length;
      });
      await run.page
        .getByRole("button", { name: "Hold the book still" })
        .click();
      await run.page.waitForTimeout(1200);
      const held = await run.page.evaluate(() => {
        const endless: unknown = Reflect.get(window, "endless");
        return Array.isArray(endless)
          ? [
              ...new Set(
                endless.map((animation: Animation) => animation.playbackRate),
              ),
            ]
          : [];
      });
      expect({ moving: moving > 0, held }).toEqual({ moving: true, held: [0] });
    },
    slow,
  );

  test(
    "moving between a chat and a book page shows no wrong frame",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const title = run.page.locator("section.thread a.title-link").first();
      const toBook = await step(run.page, () => title.click());
      const home = await step(run.page, () =>
        run.page.locator("a.work-home").click(),
      );
      await step(run.page, () => title.click());
      const back = await step(run.page, () => run.page.goBack());
      expect([toBook.wrong, home.wrong, back.wrong]).toEqual([[], [], []]);
      expect([toBook.end.page, home.end.url, back.end.url]).toEqual([
        "book",
        `/chat/${chatWithBooks}`,
        `/chat/${chatWithBooks}`,
      ]);
    },
    slow,
  );

  test(
    "opening a book puts focus on its title, and a fresh load leaves focus alone",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const title = run.page.locator("section.thread a.title-link").first();
      await title.focus();
      await step(run.page, () => run.page.keyboard.press("Enter"));
      const opened = await run.page.evaluate(() => document.activeElement?.id);
      await load(run.page, `/works/${firstBook}`);
      const fresh = await run.page.evaluate(
        () => document.activeElement?.tagName,
      );
      expect({ opened, fresh }).toEqual({
        opened: "work-title",
        fresh: "BODY",
      });
    },
    slow,
  );

  test(
    "the gliding cover's book does not swing in while it glides",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const title = run.page.locator("section.thread a.title-link").first();
      await title.click();
      await run.page.waitForSelector("main.work-page .work-book");
      const swinging = await run.page.evaluate(() =>
        (document.querySelector(".work-book")?.getAnimations() ?? []).map(
          (animation) =>
            animation instanceof CSSAnimation ? animation.animationName : "",
        ),
      );
      await run.page.waitForTimeout(settled);
      expect(swinging).toEqual([]);
    },
    slow,
  );

  test(
    "the chosen book's cover, title and author glide to its page and back",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const title = run.page.locator("section.thread a.title-link").first();
      await run.page.evaluate(() => window.readGlides());
      await step(run.page, () => title.click());
      const there = await run.page.evaluate(() => window.readGlides());
      await step(run.page, () => run.page.goBack());
      const back = await run.page.evaluate(() => window.readGlides());
      const glide = ["work-author", "work-cover", "work-title"];
      expect([there, back]).toEqual([glide, glide]);
    },
    slow,
  );

  test(
    "pointing at a book reads its page once, and scrolling past reads nothing",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const reads: string[] = [];
      const count = (request: { url: () => string }) => {
        if (request.url().includes("/_serverFn/")) reads.push(request.url());
      };
      run.page.on("request", count);
      const thread = run.page.locator("section.thread");
      const box = await thread.boundingBox();
      if (run.device === "desktop" && box !== null) {
        await run.page.mouse.move(box.x + box.width / 2, box.y + 40);
        for (const delta of [-600, 600, -600]) {
          await run.page.mouse.wheel(0, delta);
          await run.page.waitForTimeout(80);
        }
      } else {
        await thread.evaluate((element) => {
          element.scrollBy(0, -600);
        });
      }
      await run.page.waitForTimeout(settled / 2);
      const scrolled = reads.length;
      const title = run.page.locator("section.thread a.title-link").first();
      await title.hover();
      await run.page.waitForTimeout(settled / 2);
      const pointed = reads.length;
      const files: string[] = [];
      const fetched = (request: { url: () => string }) => {
        if (request.url().includes("/books/")) files.push(request.url());
      };
      run.page.on("request", fetched);
      const card = run.page.locator("section.thread li.book").nth(1);
      await card.locator("a.fetch").hover();
      await card.locator("button", { hasText: "Read here" }).hover();
      await run.page.waitForTimeout(settled / 2);
      const unread = reads.length;
      await step(run.page, () => title.click());
      run.page.off("request", count);
      run.page.off("request", fetched);
      expect([scrolled, pointed, unread, reads.length]).toEqual([0, 1, 1, 1]);
      expect(files).toEqual([]);
    },
    slow,
  );

  test(
    "a reader who asks for less motion moves to a book page and back at once",
    async () => {
      const still = await run.browser.newContext({
        ...devices[run.device],
        reducedMotion: "reduce",
      });
      const quiet = await still.newPage();
      await quiet.addInitScript(recordGlides);
      await quiet.addInitScript(countTransitions);
      await quiet.goto(`${run.world.base}/chat/${chatWithBooks}`);
      await quiet.waitForTimeout(settled);
      await quiet.locator("section.thread a.title-link").first().click();
      await quiet.waitForTimeout(settled);
      await quiet.locator("a.work-home").click();
      await quiet.waitForTimeout(settled);
      await quiet.locator("section.thread a.title-link").first().click();
      await quiet.waitForTimeout(settled);
      await quiet.goBack();
      await quiet.waitForTimeout(settled);
      const glides = await quiet.evaluate(() => window.readGlides());
      const transitions = await quiet.evaluate(() => window.readTransitions());
      const motion = await quiet.evaluate(() => {
        const row = document.querySelector(".side-row");
        const side = document.querySelector(".side");
        return {
          colour:
            row === null
              ? null
              : `${getComputedStyle(row).transitionProperty} ${getComputedStyle(row).transitionDuration}`,
          drawer:
            side === null
              ? null
              : getComputedStyle(side).transitionProperty.includes("translate"),
        };
      });
      await still.close();
      expect({ glides, transitions, motion }).toEqual({
        glides: [],
        transitions: 0,
        motion: { colour: "background-color 0.22s", drawer: false },
      });
    },
    slow,
  );

  test(
    "a browser without view transitions moves to a book page and back at once",
    async () => {
      const plain = await run.browser.newContext(devices[run.device]);
      const older = await plain.newPage();
      await older.addInitScript(() => {
        Reflect.deleteProperty(Document.prototype, "startViewTransition");
      });
      await older.addInitScript(recordFrames);
      await older.addInitScript(recordGlides);
      const faults: string[] = [];
      older.on("pageerror", (error) => faults.push(error.message));
      older.on("console", (message) => {
        const cover = message.location().url.includes("/covers/");
        const leftStream = message.text().startsWith(cutStreamOnLeaving);
        if (message.type() === "error" && !cover && !leftStream)
          faults.push(message.text());
      });
      const loaded = await load(older, `/chat/${chatWithBooks}`);
      const title = older.locator("section.thread a.title-link").first();
      const there = await step(older, () => title.click());
      const landed = await older.evaluate(() => {
        const facts = [".work-book > .cover", ".work-title", ".work-author"];
        return facts.map((selector) => {
          const found = document.querySelector(selector);
          const look = found === null ? null : getComputedStyle(found);
          return `${look?.opacity} ${look?.transform} ${look?.translate}`;
        });
      });
      const back = await step(older, () => older.goBack());
      const glides = await older.evaluate(() => window.readGlides());
      const supported = await older.evaluate(
        () => "startViewTransition" in document,
      );
      await plain.close();
      expect([loaded.wrong, there.wrong, back.wrong]).toEqual([[], [], []]);
      expect([there.end.page, back.end.page]).toEqual(["book", "chat"]);
      expect(landed).toEqual(Array(3).fill("1 none none"));
      expect({ supported, glides, faults }).toEqual({
        supported: false,
        glides: [],
        faults: [],
      });
    },
    slow,
  );
});
