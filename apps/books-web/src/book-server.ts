import { isRecord } from "./book-card";
import { createServerFn } from "@tanstack/react-start";
import {
  bookEngineSettingsFromEnvironment,
  createBookEngine,
} from "./book-engine.server";

function engine() {
  return createBookEngine(bookEngineSettingsFromEnvironment());
}

export const searchBooks = createServerFn({ method: "POST" })
  .validator((query: unknown) => {
    if (typeof query !== "string" || query.trim().length === 0) {
      throw new Error("Type what you are looking for");
    }
    return query.trim().slice(0, 512);
  })
  .handler(({ data }) => engine().search(data));

export const downloadBook = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const md5 = isRecord(input) ? input.md5 : undefined;
    const out = isRecord(input) ? input.out : undefined;
    if (typeof md5 !== "string" || !/^[0-9a-f]{32}$/i.test(md5)) {
      throw new Error("This book has no downloadable file");
    }
    if (typeof out !== "string" || !/^books-web-[a-z0-9.-]+$/.test(out)) {
      throw new Error("Unexpected download file name");
    }
    return { md5, out };
  })
  .handler(({ data }) => engine().download(data.md5, data.out));
