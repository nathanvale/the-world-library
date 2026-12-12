import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  bookEngineSettingsFromEnvironment,
  bookEngineLink,
  createBookEngine,
} from "./book-engine.server";
import {
  type BookFetchEvent,
  fetchEventLine,
  fetchFailedText,
} from "./book-fetch";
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

const epubMark = "mimetypeapplication/epub+zip";

export function formatOfBytes(head: Uint8Array): string | null {
  const text = new TextDecoder("latin1").decode(head.subarray(0, 64));
  if (text.startsWith("%PDF-")) return "pdf";
  if (
    text.startsWith("PK\u0003\u0004") &&
    text.slice(30, 30 + epubMark.length) === epubMark
  ) {
    return "epub";
  }
  return null;
}

export function requestForFormat(
  request: BookFileRequest,
  format: string | null,
): BookFileRequest {
  if (format === null || format === request.format) return request;
  const stem = request.name.slice(
    0,
    request.name.length - request.format.length,
  );
  return { ...request, name: `${stem}${format}`, format };
}

const expiredLinkText =
  "This download link has expired. Ask the librarian for the book again.";

const goneText =
  "The library no longer has this copy. Try another edition of the book.";

export function readerMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message === expiredLinkText) return expiredLinkText;
  return message.includes("(HTTP 404)") ? goneText : fetchFailedText;
}

export function oncePerKey<T>(
  running: Map<string, Promise<T>>,
  key: string,
  work: () => Promise<T>,
): Promise<T> {
  const already = running.get(key);
  if (already !== undefined) return already;
  const started = work().finally(() => {
    running.delete(key);
  });
  running.set(key, started);
  return started;
}

type Step = { readonly name: string; readonly ms: number };

export function serverTiming(steps: readonly Step[]): string {
  return steps
    .map(({ name, ms }) => `${name};dur=${String(Math.round(ms))}`)
    .join(", ");
}

type CachedBookFile = {
  readonly path: string;
  readonly sizeBytes: number;
  readonly steps: readonly Step[];
};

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

async function fetchedBookFile(
  request: BookFileRequest,
  path: string,
): Promise<CachedBookFile> {
  const began = performance.now();
  const fileUrl =
    request.signed === null
      ? (await engine().download(request.md5, request.name)).fileUrl
      : engineFileLink(request.signed);
  const asked = performance.now();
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
  await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
  await Bun.write(path, bytes);
  const steps = [
    { name: "library", ms: asked - began },
    { name: "copy", ms: performance.now() - asked },
  ];
  console.log(
    `books-web: book ${request.md5} fetched, ${String(bytes.byteLength)} bytes, ${serverTiming(steps)}`,
  );
  return { path, sizeBytes: bytes.byteLength, steps };
}

const running = new Map<string, Promise<CachedBookFile>>();

async function cachedBookFile(
  request: BookFileRequest,
): Promise<CachedBookFile> {
  const path = join(
    booksWebState(),
    "files",
    `${request.md5}.${request.format}`,
  );
  const kept = Bun.file(path);
  if (await kept.exists()) {
    return { path, sizeBytes: kept.size, steps: [{ name: "kept", ms: 0 }] };
  }
  return oncePerKey(running, path, () => fetchedBookFile(request, path));
}

type ServedBookFile = {
  readonly response: Response;
  readonly served: BookFileRequest;
};

export async function bookFileResponse(
  request: BookFileRequest,
): Promise<ServedBookFile> {
  const { path, steps } = await cachedBookFile(request);
  const head = new Uint8Array(await Bun.file(path).slice(0, 64).arrayBuffer());
  const served = requestForFormat(request, formatOfBytes(head));
  if (served.format !== request.format) {
    console.log(
      `books-web: book ${request.md5} is ${served.format}, not ${request.format}: serving it as ${served.name}`,
    );
  }
  const disposition = request.inline ? "inline" : "attachment";
  const response = new Response(Bun.file(path), {
    headers: {
      "Content-Type": contentTypes[served.format] ?? "application/octet-stream",
      "Content-Disposition": `${disposition}; filename="${served.name}"`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Server-Timing": serverTiming(steps),
    },
  });
  return { response, served };
}

export function bookFileEvents(
  fetching: Promise<{ readonly sizeBytes: number }>,
): Response {
  const encoder = new TextEncoder();
  const line = (event: BookFetchEvent) => encoder.encode(fetchEventLine(event));
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(line({ kind: "started" }));
      try {
        const { sizeBytes } = await fetching;
        controller.enqueue(line({ kind: "ready", sizeBytes }));
      } catch (error) {
        console.error("books-web: book fetch failed:", error);
        controller.enqueue(
          line({ kind: "failed", message: readerMessage(error) }),
        );
      }
      controller.close();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function bookFetchResponse(request: BookFileRequest): Response {
  return bookFileEvents(cachedBookFile(request));
}
