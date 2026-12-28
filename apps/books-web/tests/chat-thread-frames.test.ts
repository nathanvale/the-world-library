import { expect, test } from "bun:test";
import type { Page } from "playwright-core";
import type { Device } from "./support/frames";
import { chatWithBooks } from "./support/frame-world";
import { describeFrames, load, settled, slow } from "./support/frame-run";

async function openChats(page: Page, device: Device) {
  if (device === "phone") {
    await page.locator('button[aria-label="Chats"]').click();
    await page.waitForTimeout(settled / 2);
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
});
