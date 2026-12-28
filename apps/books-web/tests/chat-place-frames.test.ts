import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser, Page } from "playwright-core";
import { devices, engines, runs } from "./support/frames";
import { settled, slow } from "./support/frame-run";
import { threadPlacePage } from "./support/thread-place-page";

const place = "reopened-chat";
const namedNoteId = "note-8";

async function startPlaceServer() {
  const built = await Bun.build({
    entrypoints: [threadPlacePage],
    target: "browser",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  if (!built.success || built.outputs[0] === undefined) {
    throw new Error(
      `Could not bundle strict thread page: ${built.logs.map(String).join("\n")}`,
    );
  }
  const script = await built.outputs[0].text();
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Strict thread</title><style>body{margin:0;font-family:sans-serif;line-height:1.5}</style></head><body><div id="page"></div><script type="module" src="/app.js"></script></body></html>';
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/app.js") {
        return new Response(script, {
          headers: { "content-type": "application/javascript; charset=utf-8" },
        });
      }
      return new Response(html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  });
  return {
    base: server.url.origin,
    stop: () => {
      void server.stop(true);
    },
  };
}

async function topOfNamedNote(page: Page): Promise<number> {
  return page.locator(`#${namedNoteId}`).evaluate((note) => {
    const thread = note.closest("section.thread");
    if (thread === null) return Number.NaN;
    return (
      note.getBoundingClientRect().top - thread.getBoundingClientRect().top
    );
  });
}

async function fromEnd(page: Page): Promise<number> {
  return page
    .locator("section.thread")
    .evaluate((box) =>
      Math.round(box.scrollHeight - box.scrollTop - box.clientHeight),
    );
}

describe.skipIf(process.env.BOOKS_WEB_FRAMES !== "on")(
  "reopened chat place",
  () => {
    let server: Awaited<ReturnType<typeof startPlaceServer>> | null = null;

    beforeAll(async () => {
      server = await startPlaceServer();
    }, slow);

    afterAll(() => {
      server?.stop();
      server = null;
    });

    describe.each(runs)("in %s on a %s", (engine, device) => {
      let browser: Browser;
      let page: Page;

      beforeAll(async () => {
        browser = await engines[engine]();
        const context = await browser.newContext(devices[device]);
        page = await context.newPage();
      });

      afterAll(async () => {
        await browser.close();
      });

      test(
        "under React StrictMode in development, a reopened chat keeps its reading place within 1 px and still jumps to the end on a new question",
        async () => {
          if (server === null) throw new Error("Strict server did not start");
          await page.goto(server.base);
          await page.locator(`#${namedNoteId}`).waitFor({ timeout: 10_000 });
          await page.waitForTimeout(settled);
          expect(await fromEnd(page)).toBeLessThanOrEqual(2);

          await page.locator(`#${namedNoteId}`).evaluate((note) => {
            note.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
            note.scrollIntoView({ block: "start", behavior: "instant" });
          });
          await page.waitForFunction(
            (key) => {
              const saved = window.sessionStorage.getItem(key);
              return saved !== null && saved !== "end";
            },
            `thread-place:${place}`,
            { timeout: 4000 },
          );
          const before = await topOfNamedNote(page);

          await page.reload();
          await page.locator(`#${namedNoteId}`).waitFor({ timeout: 10_000 });
          await page.waitForTimeout(settled / 2);
          const after = await topOfNamedNote(page);
          expect(Math.abs(after - before)).toBeLessThanOrEqual(1);

          await page.locator("button", { hasText: "Ask" }).click();
          await page.waitForTimeout(settled / 2);
          expect(await fromEnd(page)).toBeLessThanOrEqual(2);
        },
        slow,
      );
    });
  },
);
