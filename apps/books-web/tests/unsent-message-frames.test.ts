import { expect, test } from "bun:test";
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
  waitForSendReady,
  waitLimit,
} from "./support/unsent-message-run";

describeFrames((run) => {
  test(
    "a failed message waits for its own chat when another chat is open",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      try {
        await run.page
          .locator("#message-box")
          .fill("a funny book about penguins");
        await run.page.locator("button.send").click();
        const first = await sends.next();
        expect(first.session).toBe(chatWithBooks);
        expect(first.text).toBe("a funny book about penguins");

        await openChatFromList(run.page, run.device, riverTitle);
        await first.fail();
        await waitForIdle(run.page);
        expect(await boxValue(run.page)).toBe("");

        await openChatFromList(run.page, run.device, gardenTitle);
        await waitForBoxValue(run.page, "a funny book about penguins");
        expect(await boxValue(run.page)).toBe("a funny book about penguins");

        await openChatFromList(run.page, run.device, riverTitle);
        await waitForBoxValue(run.page, "");
        expect(await boxValue(run.page)).toBe("");

        await openChatFromList(run.page, run.device, gardenTitle);
        await waitForBoxValue(run.page, "a funny book about penguins");
        await waitForSendReady(run.page);
        await run.page.locator("button.send").click();
        const retry = await sends.next();
        expect(retry.session).toBe(chatWithBooks);
        expect(retry.text).toBe("a funny book about penguins");
        await retry.succeed();
        await waitForBoxValue(run.page, "");
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "a failed message waits behind newer typing and returns after the newer send",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      try {
        await run.page.locator("#message-box").fill("a cosy mystery with cats");
        await run.page.locator("button.send").click();
        const first = await sends.next();
        expect(first.session).toBe(chatWithBooks);

        await run.page.locator("#message-box").fill("a short history of tea");
        await first.fail();
        await waitForNotice(run.page);
        await waitForSendReady(run.page);
        expect(await boxValue(run.page)).toBe("a short history of tea");

        await run.page.locator("button.send").click();
        const second = await sends.next();
        expect(second.session).toBe(chatWithBooks);
        expect(second.text).toBe("a short history of tea");
        await second.succeed();

        await waitForBoxValue(run.page, "a cosy mystery with cats");
        expect(await boxValue(run.page)).toBe("a cosy mystery with cats");
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "pressing Enter while a send is running keeps the typed words and sends nothing",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      try {
        await run.page
          .locator("#message-box")
          .fill("a winter story by the sea");
        await run.page.locator("button.send").click();
        const first = await sends.next();

        await run.page
          .locator("#message-box")
          .fill("a quiet novel about baking");
        await run.page.locator("#message-box").press("Enter");
        expect(await boxValue(run.page)).toBe("a quiet novel about baking");
        expect(sends.seen.length).toBe(1);

        await first.succeed();
        await waitForSendReady(run.page);
        expect(await boxValue(run.page)).toBe("a quiet novel about baking");
        expect(sends.seen.length).toBe(1);
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "an edited failed message goes back to waiting for its own chat when another opens",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      const sends = await holdSends(run.page);
      try {
        await run.page.locator("#message-box").fill("a gentle book about owls");
        await run.page.locator("button.send").click();
        const first = await sends.next();
        await first.fail();
        await waitForBoxValue(run.page, "a gentle book about owls");

        await run.page
          .locator("#message-box")
          .fill("a gentle book about snowy owls");
        await openChatFromList(run.page, run.device, riverTitle);
        await waitForBoxValue(run.page, "");
        expect(await boxValue(run.page)).toBe("");

        await openChatFromList(run.page, run.device, gardenTitle);
        await waitForBoxValue(run.page, "a gentle book about snowy owls");
        expect(await boxValue(run.page)).toBe("a gentle book about snowy owls");
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "words typed and never sent stay in the box when another chat opens",
    async () => {
      await load(run.page, `/chat/${chatWithBooks}`);
      await run.page.locator("#message-box").fill("a travel book about trains");
      await openChatFromList(run.page, run.device, riverTitle);
      expect(await boxValue(run.page)).toBe("a travel book about trains");
    },
    slow,
  );

  test(
    "a tapped idea that fails returns to its own chat",
    async () => {
      await load(run.page, "/");
      const skip = run.page.locator("button", { hasText: "Skip" });
      if ((await skip.count()) > 0) {
        await skip.first().click();
      }
      const firstIdea = run.page.locator("ul.ideas button.idea").first();
      await firstIdea.waitFor({ state: "visible", timeout: waitLimit });
      const ideaText = (await firstIdea.textContent())?.trim() ?? "";
      expect(ideaText.length).toBeGreaterThan(0);

      const sends = await holdSends(run.page);
      try {
        await firstIdea.click();
        const first = await sends.next();
        expect(first.text).toBe(ideaText);

        await openChatFromList(run.page, run.device, riverTitle);
        await first.fail();
        await waitForIdle(run.page);
        expect(await boxValue(run.page)).toBe("");

        await openChatFromList(run.page, run.device, ideaText.slice(0, 60));
        await waitForBoxValue(run.page, ideaText);
        expect(await boxValue(run.page)).toBe(ideaText);
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );

  test(
    "a new chat whose first send fails after another chat opened still gets its message back",
    async () => {
      await load(run.page, "/");
      const sends = await holdSends(run.page);
      try {
        await run.page
          .locator("#message-box")
          .fill("a funny book about otters");
        await run.page.locator("button.send").click();
        const first = await sends.next();
        expect(first.text).toBe("a funny book about otters");
        const createdSession = first.session;
        expect(createdSession).not.toBe(chatWithBooks);

        await openChatFromList(run.page, run.device, riverTitle);
        await first.fail();
        await waitForIdle(run.page);
        expect(await boxValue(run.page)).toBe("");

        await openChatFromList(
          run.page,
          run.device,
          "a funny book about otters",
        );
        await waitForBoxValue(run.page, "a funny book about otters");
        expect(new URL(run.page.url()).pathname).toBe(
          `/chat/${createdSession}`,
        );
        expect(await boxValue(run.page)).toBe("a funny book about otters");

        await waitForSendReady(run.page);
        await run.page.locator("button.send").click();
        const retry = await sends.next();
        expect(retry.session).toBe(createdSession);
        expect(retry.text).toBe("a funny book about otters");
        await retry.succeed();
        await waitForBoxValue(run.page, "");
      } finally {
        await sends.releaseAll();
      }
    },
    slow,
  );
});
