import { createFileRoute } from "@tanstack/react-router";
import {
  bookFetchResponse,
  bookFileRequest,
  bookFileResponse,
  readerMessage,
} from "../book-file.server";

export const Route = createFileRoute("/books/$md5")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const wanted = bookFileRequest(
          params.md5,
          new URL(request.url).searchParams,
        );
        if (wanted === null) {
          return new Response("Unknown book file", { status: 404 });
        }
        if (new URL(request.url).searchParams.get("as") === "ready") {
          return bookFetchResponse(wanted);
        }
        try {
          return await bookFileResponse(wanted);
        } catch (error) {
          console.error(`books-web: book ${wanted.md5} failed:`, error);
          return new Response(readerMessage(error), {
            status: 502,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      },
    },
  },
});
