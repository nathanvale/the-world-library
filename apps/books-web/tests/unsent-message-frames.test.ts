import { expect, test } from "bun:test";
import type { Page, Route } from "playwright-core";
import { isRecord } from "../src/book-card";
import type { Device } from "./support/frames";
import { chatWithBooks } from "./support/frame-world";
import { describeFrames, load, slow } from "./support/frame-run";

const gardenTitle = "Gentle books about gardens";
const riverTitle = "Books about rivers";
const waitLimit = 10_000;

type HeldSend = {
  readonly session: string;
  readonly text: string;
  readonly fail: () => Promise<void>;
  readonly succeed: () => Promise<void>;
};

type SendPayload = {
  readonly session: string;
  readonly text: string;
};

function readSerovalString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.s === "string") return value.s;
  return null;
}

function readDirectPayload(value: Record<string, unknown>): SendPayload | null {
  if (typeof value.session !== "string" || typeof value.text !== "string") {
    return null;
  }
  return { session: value.session, text: value.text };
}

function readSerovalPayload(
  value: Record<string, unknown>,
): SendPayload | null {
  if (
    !isRecord(value.p) ||
    !Array.isArray(value.p.k) ||
    !Array.isArray(value.p.v)
  ) {
    return null;
  }
  const sessionIndex = value.p.k.indexOf("session");
  const textIndex = value.p.k.indexOf("text");
  if (sessionIndex < 0 || textIndex < 0) return null;
  const session = readSerovalString(value.p.v[sessionIndex]);
  const text = readSerovalString(value.p.v[textIndex]);
  if (session === null || text === null) return null;
  return { session, text };
}

function findSessionAndText(value: unknown): SendPayload | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSessionAndText(item);
      if (found !== null) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  const matched = readDirectPayload(value) ?? readSerovalPayload(value);
  if (matched !== null) return matched;
  for (const child of Object.values(value)) {
    const found = findSessionAndText(child);
    if (found !== null) return found;
  }
  return null;
}

function parseSendBody(body: string | null): SendPayload | null {
  if (body === null) return null;
  try {
    return findSessionAndText(JSON.parse(body));
  } catch {
    return null;
  }
}

async function holdSends(page: Page) {
  const queue: HeldSend[] = [];
  const waiters: ((held: HeldSend) => void)[] = [];
  const pending = new Set<() => Promise<void>>();
  const seen: { readonly session: string; readonly text: string }[] = [];

  const handler = async (route: Route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await route.continue();
      return;
    }
    const payload = parseSendBody(request.postData());
    if (payload === null) {
      await route.continue();
      return;
    }
    seen.push(payload);
    let settled = false;
    const release = async (act: () => Promise<void>) => {
      if (settled) return;
      settled = true;
      pending.delete(abortPending);
      await act();
    };
    const abortPending = () =>
      release(() =>
        route.fulfill({
          status: 500,
          contentType: "text/plain",
          body: "Cancelled",
        }),
      );
    pending.add(abortPending);
    const held: HeldSend = {
      session: payload.session,
      text: payload.text,
      fail: () =>
        release(() =>
          route.fulfill({
            status: 500,
            contentType: "text/plain",
            body: "Connection lost",
          }),
        ),
      succeed: () => release(() => route.continue()),
    };
    const waiter = waiters.shift();
    if (waiter !== undefined) waiter(held);
    else queue.push(held);
  };

  await page.route("**/*", handler);

  return {
    seen,
    next: (): Promise<HeldSend> => {
      const ready = queue.shift();
      if (ready !== undefined) return Promise.resolve(ready);
      return new Promise<HeldSend>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("Timed out waiting for sendToChat POST"));
        }, waitLimit);
        waiters.push((held) => {
          clearTimeout(timer);
          resolve(held);
        });
      });
    },
    releaseAll: async () => {
      for (const cancel of [...pending]) await cancel();
      await page.unroute("**/*", handler);
    },
  };
}

async function openChatFromList(page: Page, device: Device, title: string) {
  if (device === "phone") {
    const chatsButton = page.locator('button[aria-label="Chats"]');
    await chatsButton.click();
    await page.locator("#chat-drawer[data-open=true]").waitFor({
      timeout: waitLimit,
    });
  }
  await page
    .locator("ul[aria-labelledby=chats-label] button.side-row")
    .filter({ hasText: title })
    .first()
    .click();
  await page.locator("h1", { hasText: title }).waitFor({ timeout: waitLimit });
}

async function boxValue(page: Page): Promise<string> {
  return page.locator("#message-box").inputValue();
}

async function waitForBoxValue(page: Page, expected: string): Promise<void> {
  await page.waitForFunction(
    (want) => {
      const box = document.getElementById("message-box");
      return box instanceof HTMLTextAreaElement && box.value === want;
    },
    expected,
    { timeout: waitLimit },
  );
}

async function waitForSendReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const button = document.querySelector("button.send");
      return button instanceof HTMLButtonElement && !button.disabled;
    },
    undefined,
    { timeout: waitLimit },
  );
}

async function waitForIdle(page: Page): Promise<void> {
  await page
    .locator('section.thread .messages[aria-busy="false"]')
    .waitFor({ timeout: waitLimit });
}

async function waitForNotice(page: Page): Promise<void> {
  await page.locator("section.thread p.notice").first().waitFor({
    timeout: waitLimit,
  });
}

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
    "a tapped idea that fails returns to its own chat and does nothing while busy",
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
