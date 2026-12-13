import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser, Page } from "playwright-core";
import {
  type Device,
  countTransitions,
  devices,
  engines,
  frameNow,
  readFrames,
  recordFrames,
  recordGlides,
  runs,
  wrongBetween,
  wrongWhileLoading,
} from "./support/frames";
import { chatWithBooks, firstBook, startWorld } from "./support/frame-world";

const settled = 1500;
const slow = 60_000;

let world: Awaited<ReturnType<typeof startWorld>>;

async function step(page: Page, act: () => Promise<unknown>) {
  const from = await frameNow(page);
  await readFrames(page);
  await act();
  await page.waitForTimeout(settled);
  const frames = await readFrames(page);
  return { wrong: wrongBetween(frames, from), end: await frameNow(page) };
}

async function load(page: Page, path: string) {
  await page.goto(`${world.base}${path}`);
  await page.waitForTimeout(settled * 2);
  const frames = await readFrames(page);
  return {
    frames,
    wrong: wrongWhileLoading(frames),
    end: await frameNow(page),
  };
}

async function openChats(page: Page, device: Device) {
  if (device === "phone") {
    await page.locator('button[aria-label="Chats"]').click();
    await page.waitForTimeout(settled / 2);
  }
}

const cutStreamOnLeaving = "Stream processing error: AbortError";

describe.skipIf(process.env.BOOKS_WEB_FRAMES !== "on")("frames", () => {
  beforeAll(async () => {
    world = await startWorld();
  });

  afterAll(() => {
    world.stop();
  });

  describe.each(runs)("in %s on a %s", (engine, device) => {
    let browser: Browser;
    let page: Page;

    beforeAll(async () => {
      browser = await engines[engine]();
      const context = await browser.newContext(devices[device]);
      page = await context.newPage();
      await page.addInitScript(recordFrames);
      await page.addInitScript(recordGlides);
      if (engine === "chromium") {
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      }
    });

    afterAll(async () => {
      await browser.close();
    });

    test(
      "a new chat paints only its finished page while it loads",
      async () => {
        const loaded = await load(page, "/");
        expect(loaded.wrong).toEqual([]);
        expect(loaded.end.title).toBe("New chat");
      },
      slow,
    );

    test(
      "an open chat paints only its finished page, at its end, while it loads",
      async () => {
        const loaded = await load(page, `/chat/${chatWithBooks}`);
        expect(loaded.wrong).toEqual([]);
        expect(loaded.end.books).toBeGreaterThan(0);
        expect(loaded.end.fromEnd).toBeLessThanOrEqual(2);
      },
      slow,
    );

    test(
      "a book page paints only its finished page while it loads",
      async () => {
        const loaded = await load(page, `/works/${firstBook}`);
        expect(loaded.wrong).toEqual([]);
        expect(loaded.end.page).toBe("book");
      },
      slow,
    );

    test(
      "the tab names the chat from the first frame",
      async () => {
        const html = await (
          await fetch(`${world.base}/chat/${chatWithBooks}`)
        ).text();
        const loaded = await load(page, "/");
        const fresh = await page.title();
        expect({
          served: /<title>([^<]*)<\/title>/.exec(html)?.[1],
          fresh,
          wrong: loaded.wrong,
        }).toEqual({
          served: "Gentle books about gardens · Bestie Books",
          fresh: "New chat · Bestie Books",
          wrong: [],
        });
      },
      slow,
    );

    test(
      "a book page's motion ends within five seconds",
      async () => {
        await load(page, `/works/${firstBook}`);
        const endless = await page.evaluate(() =>
          document
            .getAnimations()
            .map((animation) => animation.effect?.getComputedTiming())
            .filter((timing) => Number(timing?.endTime ?? 0) > 5000)
            .map((timing) => String(timing?.endTime)),
        );
        expect(endless).toEqual([]);
      },
      slow,
    );

    test(
      "a saved text size shows from the first frame",
      async () => {
        await page.context().addCookies([
          {
            name: "books-web.text-size",
            value: "largest",
            url: world.base,
          },
        ]);
        const loaded = await load(page, `/chat/${chatWithBooks}`);
        await page.context().clearCookies();
        expect(loaded.frames.map((frame) => frame.size)).toEqual(
          loaded.frames.map(() => "largest"),
        );
      },
      slow,
    );

    test(
      "moving between a chat and a book page shows no wrong frame",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        const title = page.locator("section.thread a.title-link").first();
        const toBook = await step(page, () => title.click());
        const home = await step(page, () =>
          page.locator("a.work-home").click(),
        );
        await step(page, () => title.click());
        const back = await step(page, () => page.goBack());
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
        await load(page, `/chat/${chatWithBooks}`);
        const title = page.locator("section.thread a.title-link").first();
        await title.focus();
        await step(page, () => page.keyboard.press("Enter"));
        const opened = await page.evaluate(() => document.activeElement?.id);
        await load(page, `/works/${firstBook}`);
        const fresh = await page.evaluate(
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
        await load(page, `/chat/${chatWithBooks}`);
        const title = page.locator("section.thread a.title-link").first();
        await title.click();
        await page.waitForSelector("main.work-page .work-book");
        const swinging = await page.evaluate(() =>
          (document.querySelector(".work-book")?.getAnimations() ?? []).map(
            (animation) =>
              animation instanceof CSSAnimation ? animation.animationName : "",
          ),
        );
        await page.waitForTimeout(settled);
        expect(swinging).toEqual([]);
      },
      slow,
    );

    test(
      "the chosen book's cover, title and author glide to its page and back",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        const title = page.locator("section.thread a.title-link").first();
        await page.evaluate(() => window.readGlides());
        await step(page, () => title.click());
        const there = await page.evaluate(() => window.readGlides());
        await step(page, () => page.goBack());
        const back = await page.evaluate(() => window.readGlides());
        const glide = ["work-author", "work-cover", "work-title"];
        expect([there, back]).toEqual([glide, glide]);
      },
      slow,
    );

    test(
      "pointing at a book reads its page once, and scrolling past reads nothing",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        const reads: string[] = [];
        const count = (request: { url: () => string }) => {
          if (request.url().includes("/_serverFn/")) reads.push(request.url());
        };
        page.on("request", count);
        const thread = page.locator("section.thread");
        const box = await thread.boundingBox();
        if (device === "desktop" && box !== null) {
          await page.mouse.move(box.x + box.width / 2, box.y + 40);
          for (const delta of [-600, 600, -600]) {
            await page.mouse.wheel(0, delta);
            await page.waitForTimeout(80);
          }
        } else {
          await thread.evaluate((element) => {
            element.scrollBy(0, -600);
          });
        }
        await page.waitForTimeout(settled / 2);
        const scrolled = reads.length;
        const title = page.locator("section.thread a.title-link").first();
        await title.hover();
        await page.waitForTimeout(settled / 2);
        const pointed = reads.length;
        const files: string[] = [];
        const fetched = (request: { url: () => string }) => {
          if (request.url().includes("/books/")) files.push(request.url());
        };
        page.on("request", fetched);
        const card = page.locator("section.thread li.book").nth(1);
        await card.locator("a.fetch").hover();
        await card.locator("button", { hasText: "Read here" }).hover();
        await page.waitForTimeout(settled / 2);
        const unread = reads.length;
        await step(page, () => title.click());
        page.off("request", count);
        page.off("request", fetched);
        expect([scrolled, pointed, unread, reads.length]).toEqual([0, 1, 1, 1]);
        expect(files).toEqual([]);
      },
      slow,
    );

    test(
      "a reader who asks for less motion moves to a book page and back at once",
      async () => {
        const still = await browser.newContext({
          ...devices[device],
          reducedMotion: "reduce",
        });
        const quiet = await still.newPage();
        await quiet.addInitScript(recordGlides);
        await quiet.addInitScript(countTransitions);
        await quiet.goto(`${world.base}/chat/${chatWithBooks}`);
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
        const transitions = await quiet.evaluate(() =>
          window.readTransitions(),
        );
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
                : getComputedStyle(side).transitionProperty.includes(
                    "translate",
                  ),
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
      "a refreshed chat shows its books at rest",
      async () => {
        const plain = await browser.newContext(devices[device]);
        const opened = await plain.newPage();
        await opened.addInitScript(() => {
          const risen: string[] = [];
          const tick = () => {
            for (const animation of document.getAnimations()) {
              if (
                animation instanceof CSSAnimation &&
                animation.animationName === "book-arrive"
              )
                risen.push(animation.animationName);
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          Object.assign(window, { readRisen: () => risen.length });
        });
        const read = () =>
          opened.evaluate(() =>
            Reflect.apply(Reflect.get(window, "readRisen"), window, []),
          );
        await opened.goto(`${world.base}/chat/${chatWithBooks}`);
        await opened.waitForTimeout(settled);
        const first = await read();
        await opened.reload();
        await opened.waitForTimeout(settled);
        const again = await read();
        const books = await opened.locator("section.thread li.book").count();
        await plain.close();
        expect({ first, again, books }).toEqual({
          first: 0,
          again: 0,
          books: 4,
        });
      },
      slow,
    );

    test(
      "a browser without view transitions moves to a book page and back at once",
      async () => {
        const plain = await browser.newContext(devices[device]);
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

    test.skipIf(engine === "webkit")(
      "leaving the site and pressing Back brings the chat back from the back/forward cache, up to date",
      async () => {
        const away = Bun.serve({
          port: 0,
          fetch: () =>
            new Response("<p>Somewhere else</p>", {
              headers: { "content-type": "text/html" },
            }),
        });
        const cached = await engines[engine]({
          ignoreDefaultArgs: ["--disable-back-forward-cache"],
        });
        const context = await cached.newContext(devices[device]);
        const tab = await context.newPage();
        await tab.addInitScript(() => {
          const shows: boolean[] = [];
          addEventListener("pageshow", (event) => {
            shows.push(event instanceof PageTransitionEvent && event.persisted);
          });
          Object.assign(window, { readShows: () => shows });
        });
        await tab.goto(`${world.base}/chat/${chatWithBooks}`);
        await tab.waitForTimeout(settled);
        await tab.goto(away.url.href);
        const unsay = world.librarianSays("One more garden book.");
        await tab.waitForTimeout(settled);
        await tab.goBack({ waitUntil: "commit" });
        await tab.waitForTimeout(settled);
        const restored = await tab.evaluate(() => ({
          shows: Reflect.apply(
            Reflect.get(window, "readShows"),
            window,
            [],
          ) as boolean[],
          blocked: JSON.stringify(
            Reflect.get(
              performance.getEntriesByType("navigation")[0] ?? {},
              "notRestoredReasons",
            ) ?? null,
          ),
        }));
        const books = await tab.locator("section.thread li.book").count();
        const later = await tab
          .locator("section.thread .said", { hasText: "One more garden book." })
          .count();
        await cached.close();
        unsay();
        void away.stop(true);
        const back = restored.shows.at(-1) === true;
        expect({
          shows: restored.shows,
          books,
          later,
          blocked: back ? null : restored.blocked,
        }).toEqual({ shows: [false, true], books: 4, later: 1, blocked: null });
      },
      slow,
    );

    test(
      "choosing chats moves the address and shows no wrong frame",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        await openChats(page, device);
        const other = await step(page, () =>
          page
            .locator("ul[aria-labelledby=chats-label] button.side-row")
            .filter({ hasText: "Books about rivers" })
            .click(),
        );
        const back = await step(page, () => page.goBack());
        await openChats(page, device);
        const fresh = await step(page, () =>
          page.locator('button[aria-label="New chat"]').click(),
        );
        expect([other.wrong, back.wrong, fresh.wrong]).toEqual([[], [], []]);
        expect([other.end.title, back.end.url, fresh.end.url]).toEqual([
          "Books about rivers",
          `/chat/${chatWithBooks}`,
          "/",
        ]);
      },
      slow,
    );

    test(
      "opening and closing the reader card shows no wrong frame",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        await openChats(page, device);
        const opened = await step(page, () =>
          page
            .locator("button.side-row", { hasText: "knows about me" })
            .click(),
        );
        const closed = await step(page, () => page.keyboard.press("Escape"));
        expect([opened.wrong, closed.wrong]).toEqual([[], []]);
        expect([opened.end.dialog, closed.end.dialog]).toEqual([true, false]);
      },
      slow,
    );

    test(
      "a pressed control shows it on the next frame and lets go after",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        const chip = page
          .locator(".dock .filter-chip[aria-disabled=false]")
          .first();
        const box = await chip.boundingBox();
        if (box === null) throw new Error("No filter chip to press");
        await chip.evaluate((held) => {
          const watch = { frame: 0, down: -1, shown: -1 };
          Object.assign(window, { watch });
          held.addEventListener(
            "pointerdown",
            () => {
              watch.down = watch.frame;
            },
            { capture: true },
          );
          const tick = () => {
            watch.frame += 1;
            if (
              watch.down >= 0 &&
              watch.shown < 0 &&
              getComputedStyle(held).scale === "0.96"
            ) {
              watch.shown = watch.frame;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        if (device === "phone" && engine === "chromium") {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send("Input.synthesizeTapGesture", {
            x,
            y,
            duration: 300,
            gestureSourceType: "touch",
          });
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.waitForTimeout(300);
          await page.mouse.up();
        }
        await page.waitForTimeout(settled / 2);
        const watched = await page.evaluate(() => Reflect.get(window, "watch"));
        const after = await chip.evaluate((held) => ({
          held: held.matches(":active, [data-pressed]"),
          scale: getComputedStyle(held).scale,
        }));
        expect(watched.shown - watched.down).toBe(1);
        expect(after).toEqual({ held: false, scale: "none" });
      },
      slow,
    );

    test(
      "filtering books shows no wrong frame",
      async () => {
        await load(page, `/chat/${chatWithBooks}`);
        const steps = [];
        await page.evaluate(() => {
          const moved = new Set<Animation>();
          const own = /^::view-transition-group\((?!root|dock|top-ground)/;
          const tick = () => {
            for (const animation of document.getAnimations()) {
              const { effect } = animation;
              const pseudo =
                effect instanceof KeyframeEffect ? effect.pseudoElement : null;
              if (pseudo !== null && own.test(pseudo)) moved.add(animation);
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          Object.assign(window, { movedBooks: moved });
        });
        for (const name of ["EPUB", "EPUB", "PDF"]) {
          const chip = page
            .locator(".dock .filter-chip[aria-disabled=false]")
            .filter({ hasText: name });
          steps.push((await step(page, () => chip.click())).wrong);
        }
        const groups = await page.evaluate(
          () => Reflect.get(window, "movedBooks").size,
        );
        expect({ steps, books: groups >= 2 }).toEqual({
          steps: steps.map(() => []),
          books: true,
        });
      },
      slow,
    );
  });
});
