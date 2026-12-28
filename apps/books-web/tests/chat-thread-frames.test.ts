import { expect, test } from "bun:test";
import type { Page } from "playwright-core";
import type { Device } from "./support/frames";
import { chatWithBooks, plainLongChat } from "./support/frame-world";
import { describeFrames, load, settled, slow } from "./support/frame-run";

async function openChats(page: Page, device: Device) {
  if (device === "phone") {
    await page.locator('button[aria-label="Chats"]').click();
    await page
      .locator('ul[aria-labelledby="chats-label"] button.side-row')
      .first()
      .waitFor({ state: "visible", timeout: 4000 });
  }
}

describeFrames((run) => {
  test(
    "the open chat is highlighted in the chats list and no other row is current",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      await openChats(run.page, run.device);
      const rows = run.page.locator(
        'ul[aria-labelledby="chats-label"] button.side-row',
      );
      const read = await rows.evaluateAll((buttons) =>
        buttons.map((button) => ({
          title: button.textContent?.trim() ?? "",
          current: button.getAttribute("aria-current"),
          background: getComputedStyle(button).backgroundColor,
        })),
      );
      const opened = read.find(
        (row) => row.title === "Gentle books about gardens",
      );
      const other = read.find((row) => row.title === "Books about rivers");
      const currentRows = read.filter((row) => row.current !== null);
      expect(currentRows).toHaveLength(1);
      expect(currentRows[0]?.title).toBe("Gentle books about gardens");
      expect(other?.background).toBe("rgba(0, 0, 0, 0)");
      expect(opened?.background).not.toBe(other?.background);
    },
    slow,
  );

  test(
    "a long plain-text chat scrolls by keyboard with a keyboard-only focus ring and keeps following after focus (WebKit focuses the thread directly where Tab skips it)",
    async () => {
      await load(run.page, `/chat/${plainLongChat}`);
      const thread = run.page.locator("section.thread");
      expect(await thread.locator("a, li.book").count()).toBe(0);
      const start = await thread.evaluate((box) => ({
        scrollTop: box.scrollTop,
        scrollHeight: box.scrollHeight,
        clientHeight: box.clientHeight,
      }));
      expect(start.scrollHeight).toBeGreaterThan(start.clientHeight + 200);
      expect(
        start.scrollHeight - start.scrollTop - start.clientHeight,
      ).toBeLessThanOrEqual(2);

      await run.page.locator('button[aria-label="Largest text"]').focus();
      await run.page.keyboard.press("Tab");
      const tabbed = await thread.evaluate(
        (box) => document.activeElement === box,
      );
      if (!tabbed && run.engine === "webkit") {
        await thread.evaluate((box) => {
          if (box instanceof HTMLElement) box.focus();
        });
      }
      const keyboardFocus = await thread.evaluate((box) => ({
        focused: document.activeElement === box,
        outlineStyle: getComputedStyle(box).outlineStyle,
      }));
      expect(keyboardFocus).toEqual({
        focused: true,
        outlineStyle: "solid",
      });

      await run.page.keyboard.press("PageUp");
      await run.page.waitForFunction(
        (before) => {
          const box = document.querySelector("section.thread");
          return box !== null && box.scrollTop < before - 50;
        },
        start.scrollTop,
        { timeout: 4000 },
      );

      await run.page.locator("#message-box").focus();
      await thread.click({ position: { x: 16, y: 16 } });
      const mouseOutline = await thread.evaluate(
        (box) => getComputedStyle(box).outlineStyle,
      );
      expect(mouseOutline).toBe("none");

      await run.page.goto(`${run.world.base}/`);
      await run.page.evaluate(() => {
        window.sessionStorage.clear();
      });
      await load(run.page, `/chat/${plainLongChat}`);
      const beforeFollow = await thread.evaluate((box) =>
        Math.round(box.scrollHeight - box.scrollTop - box.clientHeight),
      );
      expect(beforeFollow).toBeLessThanOrEqual(2);
      await thread.evaluate((box) => {
        if (box instanceof HTMLElement) box.focus();
      });
      expect(
        await thread.evaluate((box) => document.activeElement === box),
      ).toBe(true);
      const replyText = "A quiet evening chapter arrives at the end.";
      const undo = run.world.librarianSaysPlain(replyText);
      try {
        await run.page
          .locator("section.thread .said:not([data-revealing])", {
            hasText: replyText,
          })
          .waitFor({ timeout: 8000 });
        const afterFollow = await thread.evaluate((box) =>
          Math.round(box.scrollHeight - box.scrollTop - box.clientHeight),
        );
        expect(afterFollow).toBeLessThanOrEqual(2);
      } finally {
        undo();
      }
    },
    slow,
  );

  test(
    "a reply that ends before the send resolves clears the working note and keeps it gone",
    async () => {
      const question = "A quick question about owls";
      const release = Promise.withResolvers<void>();
      let held = false;
      const intercept = async (
        route: Parameters<Parameters<Page["route"]>[1]>[0],
      ) => {
        const body = route.request().postData() ?? "";
        if (!body.includes(question)) {
          await route.continue();
          return;
        }
        held = true;
        const response = await route.fetch();
        await release.promise;
        await route.fulfill({ response });
      };
      await run.page.route("**/_serverFn/*", intercept);
      try {
        await load(run.page, "/");
        await run.page.locator("#message-box").fill(question);
        await run.page.locator("button.send").click();
        await run.page
          .locator("section.thread .said:not([data-revealing])", {
            hasText: "The first few are novels.",
          })
          .waitFor({ timeout: 15_000 });
        expect(held).toBe(true);
        const working = run.page.locator("section.thread p.working");
        expect(await working.getAttribute("data-quiet")).toBe("false");
        release.resolve();
        await run.page
          .locator('section.thread p.working[data-quiet="true"]')
          .waitFor({ state: "attached", timeout: 3000 });
        await run.page.waitForTimeout(settled);
        expect(await working.getAttribute("data-quiet")).toBe("true");
      } finally {
        release.resolve();
        await run.page.unroute("**/_serverFn/*", intercept);
      }
    },
    slow,
  );
});
