import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { testFolder } from "./support/test-folder";
import {
  discardCard,
  readReaderPage,
  readerFolder,
  saveToShelf,
  saveCard,
  saveLibrarianFile,
  saveOnce,
} from "../src/reader-state.server";

const rerun = "rerun: bun test apps/books-web/tests/reader-state.test.ts";
const melanie = { id: "melanie", name: "Melanie", email: "m@example.com" };
const nathan = { id: "nathan", name: "Nathan", email: "n@example.com" };
const md5 = "04cefa6a0000000000000000000000aa";

let home = "";
const kept = process.env.XDG_STATE_HOME;

beforeAll(() => {
  home = testFolder("books-web-readers-");
  process.env.XDG_STATE_HOME = join(home, "state");
});

afterAll(async () => {
  if (kept === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = kept;
  await rm(home, { recursive: true, force: true });
});

describe("each reader's own page", () => {
  test("a first visit asks the questions and has an empty card", async () => {
    const page = await readReaderPage(melanie);
    expect(
      [page.name, page.once, page.card.lovedBooks, page.shelf, page.note],
      rerun,
    ).toEqual([
      "Melanie",
      { firstQuestions: "waiting", noteSeen: false },
      [],
      [],
      null,
    ]);
  });

  test("a saved card and saved book are kept for that reader only, readable by them alone", async () => {
    await saveCard(melanie, { lovedBooks: ["Cloudstreet"], health: "x" });
    await saveToShelf(melanie, { md5, name: "books-web-breath.pdf" });
    const hers = await readReaderPage(melanie);
    const his = await readReaderPage(nathan);
    const mode = (await stat(join(readerFolder(melanie), "card.json"))).mode;
    expect(
      {
        hers: [hers.card.lovedBooks, hers.shelf.map((book) => book.title)],
        his: [his.card.lovedBooks, his.shelf],
        onDisk: Object.keys(
          await Bun.file(join(readerFolder(melanie), "card.json")).json(),
        ).includes("health"),
        mode: (mode & 0o777).toString(8),
      },
      rerun,
    ).toEqual({
      hers: [["Cloudstreet"], ["Breath"]],
      his: [[], []],
      onDisk: false,
      mode: "600",
    });
  });

  test("Nathan's note shows until it is closed, then never again", async () => {
    await mkdir(readerFolder(melanie), { recursive: true });
    await Bun.write(join(readerFolder(melanie), "note.md"), "Hi Mel.\n");
    const before = (await readReaderPage(melanie)).note;
    await saveOnce(melanie, { noteSeen: true });
    const after = (await readReaderPage(melanie)).note;
    expect([before, after], rerun).toEqual([
      { text: "Hi Mel.", picture: false },
      null,
    ]);
  });

  test("the librarian prompt is the base prompt plus that reader's notes", async () => {
    const base = join(home, "librarian.md");
    await Bun.write(base, "You are the librarian.\n");
    const prompt = await Bun.file(
      await saveLibrarianFile(melanie, base),
    ).text();
    expect(prompt.split("\n").slice(0, 3), rerun).toEqual([
      "You are the librarian.",
      "",
      "## Reader notes",
    ]);
    expect(prompt, rerun).toContain("- Books loved: Cloudstreet");
    expect(prompt, rerun).toContain("- Recently borrowed: Breath");
  });

  test("clearing forgets the card and the borrowed books", async () => {
    await discardCard(melanie);
    const page = await readReaderPage(melanie);
    expect([page.card.lovedBooks, page.shelf], rerun).toEqual([[], []]);
  });
});
