import { createFileRoute } from "@tanstack/react-router";
import { bookFileRequest, bookFileResponse } from "../book-file.server";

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
        try {
          return await bookFileResponse(wanted);
        } catch (error) {
          return new Response(String(error), { status: 502 });
        }
      },
    },
  },
});
