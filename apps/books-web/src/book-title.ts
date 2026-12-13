type ShownTitle = {
  readonly title: string;
  readonly subtitle: string | null;
};

const asides = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g;
const edgeMarks = /^[\s.,:;|/•·*_~=+-]+|[\s,:;|/•·*_~=+-]+$/g;
const partMarks =
  /\s+[-|–—·•=]\s+|\s*-{2,}\s*|(?<=\p{L})-\s+(?=\p{Lu})|\s+\/\s+|\.\s+(?=[A-Z0-9])/u;
const listMarks = /\s+[-|–—·•/]\s+|\s*-{2,}\s*|\.\s+(?=[A-Z0-9])|\s*;\s*/;

const smallWords = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "but",
  "by",
  "for",
  "from",
  "in",
  "into",
  "nor",
  "of",
  "on",
  "or",
  "per",
  "the",
  "to",
  "via",
  "vs",
  "with",
]);

const capitalWords = new Set([
  "abc",
  "adhd",
  "ai",
  "bbc",
  "bbq",
  "cbt",
  "css",
  "dbt",
  "diy",
  "dk",
  "dna",
  "faq",
  "html",
  "lgbtq",
  "nasa",
  "nhs",
  "nyc",
  "ocd",
  "pdf",
  "ptsd",
  "sql",
  "tv",
  "uk",
  "usa",
  "ww1",
  "ww2",
  "wwi",
  "wwii",
]);

const seriesNumber =
  /^(?<series>\p{L}[^:]*?)[\s,]+(?:(?:no\.?|vol\.?|volume|book|band|tome|libro)\s*)?(?<hash>#)?(?<number>\d{1,3})\s*(?:[-:–—•|]|\.\s)\s*(?<rest>\p{L}.*)$/iu;

const romanNumber = /^(?:x{0,2})(?:ix|iv|v?i{0,3})$/i;

const shopWords = new Set([
  "adult",
  "adults",
  "beginners",
  "blank",
  "book",
  "books",
  "cookbook",
  "diary",
  "edition",
  "ebook",
  "gift",
  "gifts",
  "guide",
  "hardcover",
  "idea",
  "ideas",
  "journal",
  "keyboard",
  "kids",
  "kindle",
  "lined",
  "log",
  "music",
  "notebook",
  "novel",
  "novela",
  "pages",
  "paperback",
  "perfect",
  "roman",
  "romanzo",
  "score",
  "sheet",
  "songbook",
  "songbooks",
  "workbook",
]);

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 0);
}

function contentWords(text: string): string[] {
  return wordsOf(text).filter((word) => !smallWords.has(word));
}

function tidy(text: string): string {
  return text
    .replace(asides, " ")
    .replace(/[_\s]+/g, " ")
    .replace(/\s+([:;,.!?])/g, "$1")
    .replace(/([:;,])(?=\S)/g, "$1 ")
    .replace(/\s+/g, " ")
    .replace(edgeMarks, "")
    .replace(/(?<!\.\.)\.$/, "")
    .trim();
}

function caseOf(word: string): "upper" | "lower" | "mixed" | "none" {
  const letters = word.replace(/[^\p{L}]/gu, "");
  if (letters.length === 0) return "none";
  if (letters === letters.toUpperCase()) return "upper";
  if (letters === letters.toLowerCase()) return "lower";
  return "mixed";
}

function casesOf(text: string): ReturnType<typeof caseOf>[] {
  return text
    .split(" ")
    .filter((word) => word.replace(/[^\p{L}]/gu, "").length > 1)
    .map(caseOf);
}

function shouts(text: string): boolean {
  const cases = casesOf(text);
  const upper = cases.filter((each) => each === "upper").length;
  return upper * 2 > cases.length;
}

function whispers(text: string): boolean {
  const cases = casesOf(text);
  return cases.length > 0 && cases.every((each) => each === "lower");
}

function casedWord(word: string, first: boolean): string {
  const bare = word
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (capitalWords.has(bare) || (bare.length > 1 && romanNumber.test(bare))) {
    return word.toUpperCase();
  }
  const lower = word.toLowerCase();
  if (!first && smallWords.has(bare)) return lower;
  return lower
    .replace(/^([^\p{L}\p{N}]*)(\p{L})/u, (_, lead: string, letter: string) => {
      return `${lead}${letter.toUpperCase()}`;
    })
    .replace(/([-/])(\p{L})/gu, (_, mark: string, letter: string) => {
      return `${mark}${letter.toUpperCase()}`;
    });
}

function openingCapital(text: string): string {
  return text.replace(/^\p{Ll}+(?=[\s,;:.!?]|$)/u, (word) => {
    return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
  });
}

function eachWordCased(text: string): string {
  let first = true;
  return text
    .split(" ")
    .map((word) => {
      const cased = casedWord(word, first);
      first = /[:.!?]$/.test(word);
      return cased;
    })
    .join(" ");
}

function acronymsCased(text: string): string {
  return text
    .split(" ")
    .map((word) => {
      const bare = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      const lower = bare.toLowerCase();
      const plain = bare.slice(1) === lower.slice(1);
      return bare.length > 2 && plain && capitalWords.has(lower)
        ? word.replace(bare, bare.toUpperCase())
        : word;
    })
    .join(" ");
}

function mixedCased(text: string): string {
  return acronymsCased(openingCapital(text));
}

export function shownWords(text: string): string {
  return shouts(text) || whispers(text)
    ? eachWordCased(text)
    : mixedCased(text);
}

function echoed(text: string): string {
  const twice = /^(.+?)\s*(?:the\s+)?\1$/i.exec(text);
  if (twice?.[1] === undefined || twice[1].length < 4) return text;
  return text.slice(twice[1].length).trim();
}

function isListSubtitle(head: string, subtitle: string): boolean {
  const parts = subtitle.split(listMarks).filter((part) => part.length > 0);
  if (parts.length >= 3) return true;
  const words = contentWords(subtitle);
  if (words.length === 0) return true;
  const headWords = new Set(contentWords(head));
  const seen = new Set<string>();
  let filler = 0;
  for (const word of words) {
    if (headWords.has(word) || seen.has(word) || shopWords.has(word)) {
      filler += 1;
    }
    seen.add(word);
  }
  return filler * 2 > words.length || filler === words.length;
}

function withoutSeriesNumber(text: string): string {
  const { series, hash, number, rest } = seriesNumber.exec(text)?.groups ?? {};
  if (series === undefined || number === undefined || rest === undefined) {
    return text;
  }
  const named = contentWords(series);
  const opens =
    contentWords(rest).slice(0, named.length).join(" ") === named.join(" ");
  const numbered = hash === "#" || number.startsWith("0");
  return named.length > 0 && (opens || numbered) ? rest : text;
}

function lastPart(text: string): string {
  return text.split("//").at(-1)?.trim() ?? text;
}

function splitTitle(text: string): ShownTitle {
  const colon = text.indexOf(":");
  if (colon > 0) {
    const head = tidy(text.slice(0, colon));
    return { title: head, subtitle: tidy(text.slice(colon + 1)) || null };
  }
  const mark = partMarks.exec(text);
  if (mark !== null && mark.index > 0) {
    const head = tidy(text.slice(0, mark.index));
    const rest = tidy(text.slice(mark.index + mark[0].length));
    const words = wordsOf(head).length;
    const dotted = mark[0].trim() === ".";
    if (rest.length > 0 && (!dotted || words > 1)) {
      return { title: head, subtitle: rest };
    }
  }
  return { title: text, subtitle: null };
}

function keptParts(text: string): ShownTitle {
  const parts = splitTitle(text);
  if (parts.subtitle === null) return parts;
  if (isListSubtitle(parts.title, parts.subtitle)) {
    return { title: keptParts(parts.title).title, subtitle: null };
  }
  const inner = splitTitle(parts.title);
  if (inner.subtitle !== null && isListSubtitle(inner.title, inner.subtitle)) {
    return { title: inner.title, subtitle: parts.subtitle };
  }
  return parts;
}

export function shownTitle(catalogTitle: string): ShownTitle {
  const whole = withoutSeriesNumber(tidy(echoed(lastPart(tidy(catalogTitle)))));
  if (whole.length === 0) return { title: "Untitled", subtitle: null };
  const parts = keptParts(whole);
  const quiet = whispers(whole);
  const cased = (part: string) =>
    quiet || shouts(part) ? eachWordCased(part) : mixedCased(part);
  return {
    title: cased(parts.title),
    subtitle: parts.subtitle === null ? null : cased(parts.subtitle),
  };
}

export function titleLine(shown: ShownTitle): string {
  return shown.subtitle === null
    ? shown.title
    : `${shown.title}: ${shown.subtitle}`;
}

export const coverTitleSize = 60;
export const cardTitleSize = 80;

export function cutTitle(text: string, most: number): string {
  if (text.length <= most) return text;
  const cut = text.slice(0, most - 1);
  const space = cut.lastIndexOf(" ");
  const kept = (space > most / 2 ? cut.slice(0, space) : cut)
    .replace(/[\s.,:;|/•·&+-]+$/, "")
    .split(" ");
  while (kept.length > 1 && smallWords.has((kept.at(-1) ?? "").toLowerCase())) {
    kept.pop();
  }
  return `${kept.join(" ")}…`;
}
