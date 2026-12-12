import { createFileRoute } from "@tanstack/react-router";
import { bookCoverResponse, coverRequest } from "../book-cover.server";

export const Route = createFileRoute("/covers/$md5")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const editions = coverRequest(
          params.md5,
          new URL(request.url).searchParams,
        );
        if (editions === null) {
          return new Response("Unknown book cover", { status: 404 });
        }
        try {
          return await bookCoverResponse(editions);
        } catch (error) {
          console.error(`books-web: cover ${params.md5} failed:`, error);
          return new Response("No cover just now", { status: 502 });
        }
      },
    },
  },
});
