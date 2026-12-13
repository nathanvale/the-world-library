import {
  readerFromEnv,
  readHousehold,
  requestReader,
} from "./src/reader.server";
import { linkPreviewResponse } from "./src/link-preview.server";
import { readerRoute } from "./src/reader-route";

type StartHandler = {
  readonly fetch: (request: Request) => Response | Promise<Response>;
};

const serverEntryPath: string = `${import.meta.dir}/dist/server/server.js`;
const serverEntry: unknown = await import(serverEntryPath);

function startHandlerOf(entry: unknown): StartHandler {
  const handler: unknown =
    typeof entry === "object" && entry !== null
      ? Reflect.get(entry, "default")
      : undefined;
  const fetchRequest: unknown =
    typeof handler === "object" && handler !== null
      ? Reflect.get(handler, "fetch")
      : undefined;
  if (typeof fetchRequest !== "function") {
    throw new Error("Run bun run build before bun run start");
  }
  return {
    fetch: (request) => Reflect.apply(fetchRequest, handler, [request]),
  };
}

const startHandler = startHandlerOf(serverEntry);
if (readerFromEnv().length > 0) {
  throw new Error(
    "BOOKS_WEB_DEV_READER is for bun run dev only: remove it from the books-web server environment",
  );
}
const household = await readHousehold();
const port = Number(process.env.PORT ?? 3018);
const longestBookFetchSeconds = 255;
const hashedFile = "public, max-age=31536000, immutable";

Bun.serve({
  port,
  idleTimeout: longestBookFetchSeconds,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/assets/") && !path.includes("..")) {
      const file = Bun.file(`${import.meta.dir}/dist/client${path}`);
      if (await file.exists()) {
        return new Response(file, { headers: { "Cache-Control": hashedFile } });
      }
    }
    const preview = await linkPreviewResponse(request, household.publicOrigin);
    if (preview !== null) return preview;
    const reader = await requestReader(request);
    const turnedAway = readerRoute(request, reader !== null, household);
    return turnedAway ?? startHandler.fetch(request);
  },
});

console.log(`books-web listening on http://localhost:${String(port)}`);
