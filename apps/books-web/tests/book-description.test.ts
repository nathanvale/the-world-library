import { describe, expect, test } from "bun:test";
import { first, worldOf } from "./support/enrichment-world";

const rerun = "rerun: bun test apps/books-web/tests/book-description.test.ts";

async function shownDescription(
  description: string,
  title = "",
): Promise<string | null> {
  const { enrich } = await worldOf({
    records: { [first]: { record: { description, identifiers: {} } } },
    answers: {},
  });
  const enrichment = await enrich({ editions: [first], title, author: "" });
  return enrichment.description;
}

describe("which catalogue descriptions are worth showing", () => {
  const story =
    "A funny and tender memoir about the rules boys are taught, and what it costs to follow them.";
  const longTitle =
    "How not to be a boy: rules for being a man: don't cry, love sports, play rough, drink beer, don't talk about feelings";

  test("a sentence about the book is shown", async () => {
    expect(await shownDescription(story), rerun).toBe(story);
  });

  test("a sentence about the book is shown beside its own long title", async () => {
    expect(await shownDescription(story, longTitle), rerun).toBe(story);
  });

  test("a sentence of exactly twelve words is shown", async () => {
    const twelve =
      "She walks the coast road home each night and counts the waves.";
    expect(await shownDescription(twelve), rerun).toBe(twelve);
  });

  test("a sentence of eleven words is not", async () => {
    expect(
      await shownDescription(
        "She walks the coast road home every night counting the waves.",
      ),
      rerun,
    ).toBeNull();
  });

  test("one dash pair inside a sentence is shown", async () => {
    const aside =
      "Galloway on money -- and on what fathers owe their sons, told plainly and warmly.";
    expect(await shownDescription(aside), rerun).toBe(aside);
  });

  test("a table of contents is not", async () => {
    expect(
      await shownDescription(
        "Boys can't get enough of Dad -- Boys aren't shy -- Boys love sport -- Boys are brave -- Boys don't cry.",
      ),
      rerun,
    ).toBeNull();
  });

  test("a shelf note is not", async () => {
    expect(
      await shownDescription(
        "1 volume (large print) ; 24 cm. Don't cry; love sport; play rough; drink beer; don't talk about feelings.",
      ),
      rerun,
    ).toBeNull();
  });

  test("the book's own long title said again is not", async () => {
    expect(
      await shownDescription(
        "Rules for being a man: don't cry, love sport, play rough, drink beer, don't talk about feelings. A memoir.",
        longTitle,
      ),
      rerun,
    ).toBeNull();
  });

  test("a subtitle with no sentence is not", async () => {
    expect(
      await shownDescription(
        "Rules For Being A Man: Don't Cry Love Sport Play Rough Drink Beer Don't Talk About Feelings",
      ),
      rerun,
    ).toBeNull();
  });
});

describe("where a description starts", () => {
  const studies =
    "Studies show people overestimate the happiness that things will bring them, and underestimate experiences.";

  test("a short fragment cut from the middle of a list is dropped", async () => {
    expect(
      await shownDescription(
        `To rejection. Cool vacation > Cool car. ${studies}`,
      ),
      rerun,
    ).toBe(studies);
  });

  test("an opening that starts in lower case is dropped", async () => {
    const soldier =
      "A soldier comes back to a town that has forgotten him, and to a wife who has not.";
    expect(
      await shownDescription(`of the war, and his long road home. ${soldier}`),
      rerun,
    ).toBe(soldier);
  });

  test("markdown bold markers are taken out", async () => {
    expect(
      await shownDescription(
        "__**What does it mean to be male today?**__ Grayson Perry looks at the men in charge, and asks what they might become.",
      ),
      rerun,
    ).toBe(
      "What does it mean to be male today? Grayson Perry looks at the men in charge, and asks what they might become.",
    );
  });

  test("an opening question is kept", async () => {
    const nixon =
      "Who was Richard Nixon? The most amazing thing about the man was not what he did as president, but that he became president.";
    expect(await shownDescription(nixon), rerun).toBe(nixon);
  });

  test("an abbreviation at the start is kept", async () => {
    const seuss =
      "Dr. Seuss wrote and drew more than sixty books, and this is the story of how he began.";
    expect(await shownDescription(seuss), rerun).toBe(seuss);
  });

  test("an opening sentence of five words is kept", async () => {
    const spring =
      "The war ended in spring. Two brothers walk home across a country that no longer knows them.";
    expect(await shownDescription(spring), rerun).toBe(spring);
  });

  test("an opening of four words is dropped", async () => {
    const brothers =
      "Two brothers walk home across a country that no longer knows them, and find each other changed.";
    expect(
      await shownDescription(`The war had ended. ${brothers}`),
      rerun,
    ).toBe(brothers);
  });
});
