import { type BookCard, isBookMd5, parseBookRecord } from "./book-card";
import {
  bookEngineSettingsFromEnvironment,
  createBookEngine,
} from "./book-engine.server";

type RecordRead = (md5: string) => Promise<unknown>;

export function bookPageRequest(input: unknown): string {
  if (typeof input !== "string" || !isBookMd5(input)) {
    throw new Error("Unknown book");
  }
  return input;
}

export async function readBookPage(
  md5: string,
  record: RecordRead,
): Promise<BookCard | null> {
  try {
    const book = parseBookRecord(await record(md5));
    return book?.md5 === md5 ? book : null;
  } catch (error) {
    console.error(`books-web: book page ${md5} failed:`, error);
    return null;
  }
}

let fromEnvironment: RecordRead | undefined;

export function bookPageFromEnvironment(md5: string): Promise<BookCard | null> {
  if (fromEnvironment === undefined) {
    const engine = createBookEngine(bookEngineSettingsFromEnvironment());
    fromEnvironment = (wanted) => engine.record(wanted);
  }
  return readBookPage(md5, fromEnvironment);
}
