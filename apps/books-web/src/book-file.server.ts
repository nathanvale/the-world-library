import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  bookEngineSettingsFromEnvironment,
  bookEngineLink,
  createBookEngine,
} from "./book-engine.server";
import { booksWebState } from "./state-folder.server";

const md5Pattern = /^[0-9a-f]{32}$/;
const namePattern = /^books-web-[a-z0-9-]+\.([a-z0-9]{2,5})$/;

const contentTypes: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  epub: "application/epub+zip",
};

type BookFileRequest = {
  readonly md5: string;
  readonly name: string;
  readonly format: string;
  readonly inline: boolean;
  readonly signed: string | null;
};

export function bookFileRequest(
  md5: string,
  query: URLSearchParams,
): BookFileRequest | null {
  const name = query.get("name") ?? "";
  const format = namePattern.exec(name)?.[1];
  if (!md5Pattern.test(md5) || format === undefined) return null;
  return {
    md5,
    name,
    format,
    inline: query.get("as") === "read",
    signed: query.get("signed"),
  };
}

const expiredLinkText =
  "This download link has expired. Ask the librarian for the book again.";

const fetchFailedText =
  "This book could not be fetched just now. Go back and try again in a minute. If it fails again, ask the librarian for a different copy.";

export function readerMessage(error: unknown): string {
  return error instanceof Error && error.message === expiredLinkText
    ? expiredLinkText
    : fetchFailedText;
}

function engine() {
  return createBookEngine(bookEngineSettingsFromEnvironment());
}

export function engineFileLink(signed: string): string {
  const engineOrigin = new URL(bookEngineLink()).origin;
  const url = new URL(signed);
  if (url.origin !== engineOrigin || !url.pathname.startsWith("/files/")) {
    throw new Error("This download link is not from the library engine");
  }
  return url.href;
}

function md5Of(bytes: ArrayBuffer): string {
  return new Bun.CryptoHasher("md5").update(bytes).digest("hex");
}

async function cachedBookFile(request: BookFileRequest): Promise<string> {
  const folder = join(booksWebState(), "files");
  const path = join(folder, `${request.md5}.${request.format}`);
  if (await Bun.file(path).exists()) return path;
  const fileUrl =
    request.signed === null
      ? (await engine().download(request.md5, request.name)).fileUrl
      : engineFileLink(request.signed);
  const fetched = await fetch(fileUrl);
  if (!fetched.ok) {
    throw new Error(
      request.signed === null
        ? `The book file failed with HTTP ${String(fetched.status)}`
        : expiredLinkText,
    );
  }
  const bytes = await fetched.arrayBuffer();
  if (md5Of(bytes) !== request.md5) {
    throw new Error("The book file did not match its catalog checksum");
  }
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await Bun.write(path, bytes);
  return path;
}

export async function bookFileResponse(
  request: BookFileRequest,
): Promise<Response> {
  const path = await cachedBookFile(request);
  const disposition = request.inline ? "inline" : "attachment";
  return new Response(Bun.file(path), {
    headers: {
      "Content-Type":
        contentTypes[request.format] ?? "application/octet-stream",
      "Content-Disposition": `${disposition}; filename="${request.name}"`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
