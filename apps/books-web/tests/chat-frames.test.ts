import { expect, test } from "bun:test";
import type { Page } from "playwright-core";
import {
  type Device,
  devices,
  engines,
  recordMovedGroups,
  recordRisen,
} from "./support/frames";
import { chatWithBooks } from "./support/frame-world";
import { describeFrames, load, settled, slow, step } from "./support/frame-run";

async function openChats(page: Page, device: Device) {
  if (device === "phone") {
    await page.locator('button[aria-label="Chats"]').click();
    await page.waitForTimeout(settled / 2);
  }
}

describeFrames((run) => {
  test(
    "a new chat paints only its finished page while it loads",
    async () => {
      const loaded = await load(run.page, "/");
      expect(loaded.wrong).toEqual([]);
      expect(loaded.end.title).toBe("New chat");
    },
    slow,
  );

  test(
    "an open chat paints only its finished run.page, at its end, while it loads",
    async () => {
      const loaded = await load(run.page, `/chat/${chatWithBooks}`);
      expect(loaded.wrong).toEqual([]);
      expect(loaded.end.books).toBeGreaterThan(0);
      expect(loaded.end.fromEnd).toBeLessThanOrEqual(2);
    },
    slow,
  );

  test(
    "the tab names the chat from the first frame",
    async () => {
      const html = await (
        await fetch(`${run.world.base}/chat/${chatWithBooks}`)
      ).text();
      const loaded = await load(run.page, "/");
      const fresh = await run.page.title();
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
    "a saved text size shows from the first frame",
    async () => {
      await run.page.context().addCookies([
        {
          name: "books-web.text-size",
          value: "largest",
          url: run.world.base,
        },
      ]);
      const loaded = await load(run.page, `/chat/${chatWithBooks}`);
      await run.page.context().clearCookies();
      expect(loaded.frames.map((frame) => frame.size)).toEqual(
        loaded.frames.map(() => "largest"),
      );
    },
    slow,
  );

  test(
    "a refreshed chat shows its books at rest",
    async () => {
      const plain = await run.browser.newContext(devices[run.device]);
      const opened = await plain.newPage();
      await opened.addInitScript(recordRisen);
      const read = () => opened.evaluate(() => window.readRisen());
      await opened.goto(`${run.world.base}/chat/${chatWithBooks}`);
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

  test.skipIf(run.engine === "webkit")(
    "leaving the site and pressing Back brings the chat back from the back/forward cache, up to date",
    async () => {
      const away = Bun.serve({
        port: 0,
        fetch: () =>
          new Response("<p>Somewhere else</p>", {
            headers: { "content-type": "text/html" },
          }),
      });
      const cached = await engines[run.engine]({
        ignoreDefaultArgs: ["--disable-back-forward-cache"],
      });
      const context = await cached.newContext(devices[run.device]);
      const tab = await context.newPage();
      await tab.addInitScript(() => {
        const shows: boolean[] = [];
        addEventListener("pageshow", (event) => {
          shows.push(event instanceof PageTransitionEvent && event.persisted);
        });
        Object.assign(window, { readShows: () => shows });
      });
      await tab.goto(`${run.world.base}/chat/${chatWithBooks}`);
      await tab.waitForTimeout(settled);
      await tab.goto(away.url.href);
      const unsay = run.world.librarianSays("One more garden book.");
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
      await load(run.page, `/chat/${chatWithBooks}`);
      await openChats(run.page, run.device);
      const other = await step(run.page, () =>
        run.page
          .locator("ul[aria-labelledby=chats-label] button.side-row")
          .filter({ hasText: "Books about rivers" })
          .click(),
      );
      const back = await step(run.page, () => run.page.goBack());
      await openChats(run.page, run.device);
      const fresh = await step(run.page, () =>
        run.page.locator('button[aria-label="New chat"]').click(),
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
      await load(run.page, `/chat/${chatWithBooks}`);
      await openChats(run.page, run.device);
      const opened = await step(run.page, () =>
        run.page
          .locator("button.side-row", { hasText: "knows about me" })
          .click(),
      );
      const closed = await step(run.page, () =>
        run.page.keyboard.press("Escape"),
      );
      expect([opened.wrong, closed.wrong]).toEqual([[], []]);
      expect([opened.end.dialog, closed.end.dialog]).toEqual([true, false]);
    },
    slow,
  );

  test(
    "a pressed control shows it on the next frame and lets go after",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const chip = run.page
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
      if (run.device === "phone" && run.engine === "chromium") {
        const cdp = await run.page.context().newCDPSession(run.page);
        await cdp.send("Input.synthesizeTapGesture", {
          x,
          y,
          duration: 300,
          gestureSourceType: "touch",
        });
      } else {
        await run.page.mouse.move(x, y);
        await run.page.mouse.down();
        await run.page.waitForTimeout(300);
        await run.page.mouse.up();
      }
      await run.page.waitForTimeout(settled / 2);
      const watched = await run.page.evaluate(() =>
        Reflect.get(window, "watch"),
      );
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
    "pressable controls answer a tap without waiting for a double tap",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const actions = await run.page.evaluate(() =>
        [
          ...new Set(
            [...document.querySelectorAll("button, a[href], summary")].map(
              (control) => getComputedStyle(control).touchAction,
            ),
          ),
        ].sort(),
      );
      expect(actions).toEqual(["manipulation"]);
    },
    slow,
  );

  test(
    "filtering books shows no wrong frame",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const steps = [];
      await run.page.evaluate(recordMovedGroups);
      for (const name of ["EPUB", "EPUB", "PDF"]) {
        const chip = run.page
          .locator(".dock .filter-chip[aria-disabled=false]")
          .filter({ hasText: name });
        steps.push((await step(run.page, () => chip.click())).wrong);
      }
      const groups = await run.page.evaluate(() => window.readMovedGroups());
      expect({ steps, books: groups >= 2 }).toEqual({
        steps: steps.map(() => []),
        books: true,
      });
    },
    slow,
  );
});
