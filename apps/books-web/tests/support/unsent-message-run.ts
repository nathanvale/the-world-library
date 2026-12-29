import type { Page, Route } from "playwright-core";
import { isRecord } from "../../src/book-card";
import type { Device } from "./frames";

export const gardenTitle = "Gentle books about gardens";
export const riverTitle = "Books about rivers";
export const waitLimit = 10_000;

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

export async function holdSends(page: Page) {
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

export async function openChatFromList(
  page: Page,
  device: Device,
  title: string,
) {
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

export async function boxValue(page: Page): Promise<string> {
  return page.locator("#message-box").inputValue();
}

export async function waitForBoxValue(
  page: Page,
  expected: string,
): Promise<void> {
  await page.waitForFunction(
    (want) => {
      const box = document.getElementById("message-box");
      return box instanceof HTMLTextAreaElement && box.value === want;
    },
    expected,
    { timeout: waitLimit },
  );
}

export async function waitForSendReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const button = document.querySelector("button.send");
      return button instanceof HTMLButtonElement && !button.disabled;
    },
    undefined,
    { timeout: waitLimit },
  );
}

export async function waitForIdle(page: Page): Promise<void> {
  await page
    .locator('section.thread .messages[aria-busy="false"]')
    .waitFor({ timeout: waitLimit });
}

export async function waitForNotice(page: Page): Promise<void> {
  await page.locator("section.thread p.notice").first().waitFor({
    timeout: waitLimit,
  });
}
