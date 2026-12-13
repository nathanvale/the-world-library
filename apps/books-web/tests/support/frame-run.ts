import { afterAll, beforeAll, describe } from "bun:test";
import type { Browser, Page } from "playwright-core";
import {
  type Device,
  type Engine,
  devices,
  engines,
  frameNow,
  readFrames,
  recordFrames,
  recordGlides,
  runs,
  wrongBetween,
  wrongWhileLoading,
} from "./frames";
import { startWorld } from "./frame-world";

export const settled = 1500;
export const slow = 60_000;

type World = Awaited<ReturnType<typeof startWorld>>;

let world: World;

export async function step(page: Page, act: () => Promise<unknown>) {
  const from = await frameNow(page);
  await readFrames(page);
  await act();
  await page.waitForTimeout(settled);
  const frames = await readFrames(page);
  return { wrong: wrongBetween(frames, from), end: await frameNow(page) };
}

export async function load(page: Page, path: string) {
  await page.goto(`${world.base}${path}`);
  await page.waitForTimeout(settled * 2);
  const frames = await readFrames(page);
  return {
    frames,
    wrong: wrongWhileLoading(frames),
    end: await frameNow(page),
  };
}

type FrameRun = {
  readonly engine: Engine;
  readonly device: Device;
  readonly page: Page;
  readonly browser: Browser;
  readonly world: World;
};

export function describeFrames(tests: (run: FrameRun) => void) {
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

      tests({
        engine,
        device,
        get page() {
          return page;
        },
        get browser() {
          return browser;
        },
        get world() {
          return world;
        },
      });
    });
  });
}
