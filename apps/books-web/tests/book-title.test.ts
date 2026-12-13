import { describe, expect, test } from "bun:test";
import { cutTitle, shownTitle, shownWords } from "../src/book-title";

const rerun = "rerun: bun test apps/books-web/tests/book-title.test.ts";

type Seen = readonly [catalog: string, title: string, subtitle: string | null];

function expectShown([catalog, title, subtitle]: Seen) {
  expect(shownTitle(catalog), `${catalog} | ${rerun}`).toEqual({
    title,
    subtitle,
  });
}

describe("a clean catalogue title is shown as it is", () => {
  const clean: Seen[] = [
    ["Charlotte's Web", "Charlotte's Web", null],
    ["Pride and Prejudice", "Pride and Prejudice", null],
    ["Normal People", "Normal People", null],
    ["The Very Hungry Caterpillar", "The Very Hungry Caterpillar", null],
    ["ADHD in Adults", "ADHD in Adults", null],
    ["Sex. Murder. Mystery", "Sex. Murder. Mystery", null],
    ["Programming Python", "Programming Python", null],
    ["iPhone for Dummies", "iPhone for Dummies", null],
  ];
  test.each(clean)("%s", (...seen) => {
    expectShown(seen);
  });
});

describe("a real subtitle is kept apart from the title", () => {
  const kept: Seen[] = [
    [
      "The Life-Changing Magic of Tidying Up: The Japanese Art of Decluttering and Organizing",
      "The Life-Changing Magic of Tidying Up",
      "The Japanese Art of Decluttering and Organizing",
    ],
    [
      "Keto Diet Cookbook: Recipes For Busy People on Keto Diet",
      "Keto Diet Cookbook",
      "Recipes For Busy People on Keto Diet",
    ],
    [
      "Dinosaur Dictionary for Kids: The Everything Guide for Kids Who Love Dinosaurs",
      "Dinosaur Dictionary for Kids",
      "The Everything Guide for Kids Who Love Dinosaurs",
    ],
    ["Curious Kids: Dinosaurs", "Curious Kids", "Dinosaurs"],
    [
      "The Artisan Bakery School - Baking Real Sourdough Bread",
      "The Artisan Bakery School",
      "Baking Real Sourdough Bread",
    ],
    [
      "Keto Diet Cookbook. Easy Keto Diet for Busy People",
      "Keto Diet Cookbook",
      "Easy Keto Diet for Busy People",
    ],
    [
      "Parent Goals: The Millennial's Guide to New Parent Preparedness",
      "Parent Goals",
      "The Millennial's Guide to New Parent Preparedness",
    ],
  ];
  test.each(kept)("%s", (...seen) => {
    expectShown(seen);
  });
});

describe("a subtitle that only lists search words is dropped", () => {
  const dropped: Seen[] = [
    [
      "2020 GREATEST POP PIANO SHEET MUSIC BOOK: Songbooks For Piano - Piano Music - Sheet Music - Piano Sheet Music Popular Songs - Piano Sheet Music - Piano Book - The Piano Book - Gift - Keyboard - Score",
      "2020 Greatest Pop Piano Sheet Music Book",
      null,
    ],
    [
      "Keto Diet: 3 Manuscripts in 1 Book - Keto Diet for Beginners - Keto Crockpot Cookbook - Ketogenic Instant Pot Cookbook",
      "Keto Diet",
      null,
    ],
    [
      "Keto diet: 3 Manuscripts in 1 Book --Keto Diet for Beginners --Keto Crockpot Cookbook--Ketogenic Instant Pot Cookbook",
      "Keto diet",
      null,
    ],
    [
      "Python Programming: Python Programming for Beginners, Python Programming for Intermediates",
      "Python Programming",
      null,
    ],
    [
      "Abstract Coloring Book: Coloring Books for Adults",
      "Abstract Coloring Book",
      null,
    ],
    [
      "Numerical Analysis I Notebook: Numerical Analysis I Notebook | Diary | Log | Journal",
      "Numerical Analysis I Notebook",
      null,
    ],
    [
      "McElhaney's Trial Notebook; Fourth Edition - Gift Edition",
      "McElhaney's Trial Notebook; Fourth Edition",
      null,
    ],
    ["Normale Menschen: Roman", "Normale Menschen", null],
    ["1984: A Novel", "1984", null],
  ];
  test.each(dropped)("%s", (...seen) => {
    expectShown(seen);
  });
});

describe("a title that is itself a list keeps its first part", () => {
  const listed: Seen[] = [
    [
      "Unstoppable Food & Fitness Journal | Made In Usa | Food Journal | Gift For Women | Fitness Planner: Meal Planner + Exercise Journal For Weight Loss & Diet Plans",
      "Unstoppable Food & Fitness Journal",
      "Meal Planner + Exercise Journal For Weight Loss & Diet Plans",
    ],
    [
      'Photography Logbook - Photography Notebook: Record lighting, settings, locations, photo shoot notes. Photographers Journal. Gift for photographer. Photography Logbook. 6x9" Notebook. Planner.',
      "Photography Logbook",
      null,
    ],
  ];
  test.each(listed)("%s", (...seen) => {
    expectShown(seen);
  });
});

describe("shouting and whispering titles read in title case", () => {
  const cased: Seen[] = [
    ["PRIDE AND PREJUDICE", "Pride and Prejudice", null],
    ["the very hungry caterpillar", "The Very Hungry Caterpillar", null],
    [
      "HALLOWEEN DECOR coloring book FOR ADULTS",
      "Halloween Decor Coloring Book for Adults",
      null,
    ],
    ["HISTORY OF WORLD WAR II", "History of World War II", null],
    ["ADHD", "ADHD", null],
    ["SUDOKU: over 500 puzzles", "Sudoku", "Over 500 puzzles"],
    [
      "Sourdough mania: the complete guide to sourdough baking",
      "Sourdough mania",
      "The complete guide to sourdough baking",
    ],
  ];
  test.each(cased)("%s", (...seen) => {
    expectShown(seen);
  });

  test("a mixed case title keeps its own capitals", () => {
    expect(shownWords("JavaScript: The Good Parts"), rerun).toBe(
      "JavaScript: The Good Parts",
    );
  });
});

describe("catalogue noise around a title is tidied away", () => {
  const tidied: Seen[] = [
    ["The Hunger Games (The Hunger Games, #1)", "The Hunger Games", null],
    ["Charlotte's Web (Z-Library)", "Charlotte's Web", null],
    ["Sapiens [epub]", "Sapiens", null],
    ["• Harry Potter · Gesamtausgabe", "Harry Potter", "Gesamtausgabe"],
    ["Python Programming:", "Python Programming", null],
    ["Gardening.", "Gardening", null],
    ["The  very   hungry caterpillar", "The very hungry caterpillar", null],
    ["Horreur/King,Stephen//Misery", "Misery", null],
    [
      "Anxiety Reset WorkbookThe Anxiety Reset Workbook",
      "The Anxiety Reset Workbook",
      null,
    ],
    ["", "Untitled", null],
    [": The Lost Chapter", "The Lost Chapter", null],
  ];
  test.each(tidied)("%s", (...seen) => {
    expectShown(seen);
  });
});

describe("a series number in front of the book's own title is dropped", () => {
  const numbered: Seen[] = [
    ["Hunger Games 01 - The Hunger Games", "The Hunger Games", null],
    ["Hunger Games 01-The Hunger Games", "The Hunger Games", null],
    [
      "Harry Potter 06: Harry Potter und der Halbblutprinz",
      "Harry Potter und der Halbblutprinz",
      null,
    ],
    ["Discworld #3: Equal Rites", "Equal Rites", null],
  ];
  test.each(numbered)("%s", (...seen) => {
    expectShown(seen);
  });

  const kept: Seen[] = [
    ["Catch-22: The Story of a War", "Catch-22", "The Story of a War"],
    [
      "Apollo 13: The Untold Story of Apollo",
      "Apollo 13",
      "The Untold Story of Apollo",
    ],
    [
      "The Art of Computer Programming, Volume 1: Fundamental Algorithms",
      "The Art of Computer Programming, Volume 1",
      "Fundamental Algorithms",
    ],
    ["Fahrenheit 451", "Fahrenheit 451", null],
  ];
  test.each(kept)("a number that is part of the title stays: %s", (...seen) => {
    expectShown(seen);
  });
});

describe("a known acronym is capitalised in a mixed case title", () => {
  const acronyms: Seen[] = [
    [
      "Dealing With Adhd In Adults: Your 8 Most Common Questions",
      "Dealing With ADHD In Adults",
      "Your 8 Most Common Questions",
    ],
    ["Learning Html and Css", "Learning HTML and CSS", null],
    ["The Uk Travel Guide", "The Uk Travel Guide", null],
  ];
  test.each(acronyms)("%s", (...seen) => {
    expectShown(seen);
  });
});

describe("a long title is cut on a word with an ellipsis", () => {
  test("a title that fits is left whole", () => {
    expect(cutTitle("The Hunger Games", 20), rerun).toBe("The Hunger Games");
  });

  test("a long title ends on a whole word", () => {
    expect(
      cutTitle(
        "Personalized Notebook Sleeping Bunny on the Moon with Stars Softcover",
        40,
      ),
      rerun,
    ).toBe("Personalized Notebook Sleeping Bunny…");
  });

  test("the cut never ends on a small word or a mark", () => {
    expect(
      cutTitle("A Journal, Blank Lined Notebook, Gift for Ramadan", 44),
      rerun,
    ).toBe("A Journal, Blank Lined Notebook, Gift…");
  });
});
