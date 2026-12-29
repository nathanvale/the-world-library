import { expect, test } from "bun:test";
import type { Route } from "playwright-core";
import { chatWithBooks } from "./support/frame-world";
import { describeFrames, load, slow } from "./support/frame-run";
import {
  boxValue,
  gardenTitle,
  holdSends,
  openChatFromList,
  riverTitle,
  waitForBoxValue,
  waitForIdle,
  waitForNotice,
  waitLimit,
} from "./support/unsent-message-run";

const routeErrorLimit = 20_000;

describeFrames((run) => {
  test(
    "a failed message returns after opening a book page and pressing Back",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      try {
        await run.page.locator("#message-box").fill("a funny book about foxes");
        await run.page.locator("button.send").click();
        await (await sends.next()).fail();
        await waitForBoxValue(run.page, "a funny book about foxes");

        await run.page.locator("a.title-link").first().click();
        await run.page.locator("main.work-page").waitFor({
          timeout: waitLimit,
        });

        await run.page.goBack();
        await run.page.locator("#message-box").waitFor({ timeout: waitLimit });
        await waitForBoxValue(run.page, "a funny book about foxes");
        expect(await boxValue(run.page)).toBe("a funny book about foxes");

        await openChatFromList(run.page, run.device, riverTitle);
        await waitForBoxValue(run.page, "");
        await openChatFromList(run.page, run.device, gardenTitle);
        await waitForBoxValue(run.page, "a funny book about foxes");
        expect(await boxValue(run.page)).toBe("a funny book about foxes");
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "a send that fails while a book page is open brings back its words and notice on Back",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      try {
        await run.page.locator("#message-box").fill("a quiet story about snow");
        await run.page.locator("button.send").click();
        const first = await sends.next();

        await run.page.locator("a.title-link").first().click();
        await run.page.locator("main.work-page").waitFor({
          timeout: waitLimit,
        });
        await first.fail();

        await run.page.goBack();
        await run.page.locator("#message-box").waitFor({ timeout: waitLimit });
        await waitForBoxValue(run.page, "a quiet story about snow");
        await waitForNotice(run.page);
        expect(await boxValue(run.page)).toBe("a quiet story about snow");
        expect(
          await run.page.locator("section.thread p.notice").count(),
        ).toBeGreaterThan(0);
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "a failed message survives a route error when opening another chat fails",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      const failServer = (route: Route) => route.abort();
      try {
        await run.page
          .locator("#message-box")
          .fill("a short history of clocks");
        await run.page.locator("button.send").click();
        await (await sends.next()).fail();
        await waitForBoxValue(run.page, "a short history of clocks");

        await run.page.route("**/_serverFn/**", failServer);
        if (run.device === "phone") {
          await run.page.locator('button[aria-label="Chats"]').click();
          await run.page.locator("#chat-drawer[data-open=true]").waitFor({
            timeout: waitLimit,
          });
        }
        await run.page
          .locator("ul[aria-labelledby=chats-label] button.side-row")
          .filter({ hasText: riverTitle })
          .first()
          .click();
        await run.page.locator("#message-box").waitFor({
          state: "detached",
          timeout: routeErrorLimit,
        });

        await run.page.unroute("**/_serverFn/**", failServer);
        await run.page.goBack();
        await run.page.locator("#message-box").waitFor({ timeout: waitLimit });
        await waitForBoxValue(run.page, "a short history of clocks");
        expect(await boxValue(run.page)).toBe("a short history of clocks");
      } finally {
        await run.page.unroute("**/_serverFn/**", failServer);
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "a new chat that gained its address and failed while a book page was open gets its words back, and / afterwards is a fresh empty chat",
    async () => {
      await load(run.page, "/");
      const sends = await holdSends(run.page);
      try {
        await run.page
          .locator("#message-box")
          .fill("a cosy mystery about lighthouses");
        await run.page.locator("button.send").click();
        const first = await sends.next();
        const createdSession = first.session;
        await run.page.waitForFunction(
          (want) => window.location.pathname === want,
          `/chat/${createdSession}`,
          { timeout: waitLimit },
        );

        await openChatFromList(run.page, run.device, gardenTitle);
        await run.page.locator("a.title-link").first().click();
        await run.page.locator("main.work-page").waitFor({
          timeout: waitLimit,
        });
        await first.fail();

        await run.page.goBack();
        await run.page.locator("#message-box").waitFor({ timeout: waitLimit });
        await waitForIdle(run.page);
        expect(await boxValue(run.page)).toBe("");

        await openChatFromList(
          run.page,
          run.device,
          "a cosy mystery about lighthouses",
        );
        expect(new URL(run.page.url()).pathname).toBe(
          `/chat/${createdSession}`,
        );
        await waitForBoxValue(run.page, "a cosy mystery about lighthouses");
        await waitForNotice(run.page);
        expect(await boxValue(run.page)).toBe(
          "a cosy mystery about lighthouses",
        );

        await openChatFromList(run.page, run.device, gardenTitle);
        await run.page.locator("a.title-link").first().click();
        await run.page.locator("main.work-page").waitFor({
          timeout: waitLimit,
        });
        await run.page.evaluate(() => window.sessionStorage.clear());
        await run.page.locator("a.work-home").click();
        await run.page.locator("h1", { hasText: "New chat" }).waitFor({
          timeout: waitLimit,
        });
        expect(new URL(run.page.url()).pathname).toBe("/");
        expect(await boxValue(run.page)).toBe("");
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );
});
