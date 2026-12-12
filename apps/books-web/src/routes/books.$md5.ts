import { createFileRoute } from "@tanstack/react-router";
import {
  bookFetchResponse,
  bookFileRequest,
  bookFileResponse,
  readerMessage,
} from "../book-file.server";
import { saveToShelf } from "../reader-state.server";
import { requestReader, readerFailure } from "../reader.server";

export const Route = createFileRoute("/books/$md5")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const reader = await requestReader(request);
        if (reader === null) {
          return new Response(readerFailure, { status: 401 });
        }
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
          const { response, served } = await bookFileResponse(wanted);
          await saveToShelf(reader, served);
          return response;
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
