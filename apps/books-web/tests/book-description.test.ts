import { describe, expect, test } from "bun:test";
import { first, worldOf } from "./support/enrichment-world";

const rerun = "rerun: bun test apps/books-web/tests/book-description.test.ts";

describe("which catalogue descriptions are worth showing", () => {
  const story =
    "A funny and tender memoir about the rules boys are taught, and what it costs to follow them.";
  const shown = async (description: string, title = "") => {
    const { enrich } = await worldOf({
      records: { [first]: { record: { description, identifiers: {} } } },
      answers: {},
    });
    const enrichment = await enrich({ editions: [first], title, author: "" });
    return enrichment.description;
  };

  const longTitle =
    "How not to be a boy: rules for being a man: don't cry, love sports, play rough, drink beer, don't talk about feelings";

  test("a sentence about the book is shown", async () => {
    expect(await shown(story), rerun).toBe(story);
  });

  test("a sentence about the book is shown beside its own long title", async () => {
    expect(await shown(story, longTitle), rerun).toBe(story);
  });

  test("a sentence of exactly twelve words is shown", async () => {
    const twelve =
      "She walks the coast road home each night and counts the waves.";
    expect(await shown(twelve), rerun).toBe(twelve);
  });

  test("a sentence of eleven words is not", async () => {
    expect(
      await shown(
        "She walks the coast road home every night counting the waves.",
      ),
      rerun,
    ).toBeNull();
  });

  test("one dash pair inside a sentence is shown", async () => {
    const aside =
      "Galloway on money -- and on what fathers owe their sons, told plainly and warmly.";
    expect(await shown(aside), rerun).toBe(aside);
  });

  test("a table of contents is not", async () => {
    expect(
      await shown(
        "Boys can't get enough of Dad -- Boys aren't shy -- Boys love sport -- Boys are brave -- Boys don't cry.",
      ),
      rerun,
    ).toBeNull();
  });

  test("a shelf note is not", async () => {
    expect(
      await shown(
        "1 volume (large print) ; 24 cm. Don't cry; love sport; play rough; drink beer; don't talk about feelings.",
      ),
      rerun,
    ).toBeNull();
  });

  test("the book's own long title said again is not", async () => {
    expect(
      await shown(
        "Rules for being a man: don't cry, love sport, play rough, drink beer, don't talk about feelings. A memoir.",
        longTitle,
      ),
      rerun,
    ).toBeNull();
  });

  test("a subtitle with no sentence is not", async () => {
    expect(
      await shown(
        "Rules For Being A Man: Don't Cry Love Sport Play Rough Drink Beer Don't Talk About Feelings",
      ),
      rerun,
    ).toBeNull();
  });
});
