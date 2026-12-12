import { chmod, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "./book-card";
import {
  type ReaderCard,
  type ShelfBook,
  emptyCard,
  librarianNotes,
  readerCardFrom,
  shelfFrom,
  shelfWith,
} from "./reader-card";
import type { Reader } from "./reader-assertion";
import { booksWebState } from "./state-folder.server";

type FirstQuestions = "waiting" | "answered" | "skipped";

type Once = {
  readonly firstQuestions: FirstQuestions;
  readonly noteSeen: boolean;
};

export type ReaderNote = {
  readonly text: string;
  readonly picture: boolean;
};

export type ReaderPage = {
  readonly name: string;
  readonly card: ReaderCard;
  readonly shelf: readonly ShelfBook[];
  readonly once: Once;
  readonly note: ReaderNote | null;
  readonly notes: string;
};

export function readerFolder(reader: Reader): string {
  return join(booksWebState(), "readers", reader.id);
}

async function readJson(path: string): Promise<unknown> {
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  try {
    return await file.json();
  } catch {
    return null;
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
  await Bun.write(path, `${JSON.stringify(value, null, 2)}\n`);
  await chmod(path, 0o600);
}

const cardFile = (reader: Reader) => join(readerFolder(reader), "card.json");
const shelfFile = (reader: Reader) => join(readerFolder(reader), "shelf.json");
const onceFile = (reader: Reader) => join(readerFolder(reader), "visits.json");
export const notePictureFile = (reader: Reader) =>
  join(readerFolder(reader), "note.png");

async function readCard(reader: Reader): Promise<ReaderCard> {
  return readerCardFrom(await readJson(cardFile(reader)));
}

export async function saveCard(
  reader: Reader,
  card: unknown,
): Promise<ReaderCard> {
  const kept = readerCardFrom(card);
  await writeJson(cardFile(reader), kept);
  return kept;
}

export async function discardCard(reader: Reader): Promise<void> {
  await writeJson(cardFile(reader), emptyCard);
  await rm(shelfFile(reader), { force: true });
}

async function readShelf(reader: Reader): Promise<readonly ShelfBook[]> {
  return shelfFrom(await readJson(shelfFile(reader)));
}

export async function saveToShelf(
  reader: Reader,
  book: { readonly md5: string; readonly name: string },
): Promise<void> {
  const shelf = shelfWith(await readShelf(reader), book, Date.now());
  await writeJson(shelfFile(reader), shelf);
}

function firstQuestionsOf(value: unknown): FirstQuestions {
  return value === "answered" || value === "skipped" ? value : "waiting";
}

async function readOnce(reader: Reader): Promise<Once> {
  const saved = await readJson(onceFile(reader));
  const kept = isRecord(saved) ? saved : {};
  return {
    firstQuestions: firstQuestionsOf(kept.firstQuestions),
    noteSeen: kept.noteSeen === true,
  };
}

export async function saveOnce(
  reader: Reader,
  change: Partial<Once>,
): Promise<void> {
  await writeJson(onceFile(reader), {
    ...(await readOnce(reader)),
    ...change,
  });
}

async function readNote(reader: Reader): Promise<ReaderNote | null> {
  const file = Bun.file(join(readerFolder(reader), "note.md"));
  if (!(await file.exists())) return null;
  const text = (await file.text()).trim();
  if (text.length === 0) return null;
  return { text, picture: await Bun.file(notePictureFile(reader)).exists() };
}

export async function readReaderPage(reader: Reader): Promise<ReaderPage> {
  const [card, shelf, once, note] = await Promise.all([
    readCard(reader),
    readShelf(reader),
    readOnce(reader),
    readNote(reader),
  ]);
  return {
    name: reader.name,
    card,
    shelf,
    once,
    note: once.noteSeen ? null : note,
    notes: librarianNotes(reader.name, card, shelf),
  };
}

export async function saveLibrarianFile(
  reader: Reader,
  librarianFile: string,
): Promise<string> {
  const [base, card, shelf] = await Promise.all([
    Bun.file(librarianFile).text(),
    readCard(reader),
    readShelf(reader),
  ]);
  const path = join(readerFolder(reader), "librarian.md");
  await mkdir(readerFolder(reader), { recursive: true, mode: 0o700 });
  await Bun.write(
    path,
    `${base.trimEnd()}\n\n## Reader notes\n\n${librarianNotes(reader.name, card, shelf)}\n`,
  );
  await chmod(path, 0o600);
  return path;
}
