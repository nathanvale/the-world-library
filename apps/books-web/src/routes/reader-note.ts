import { createFileRoute } from "@tanstack/react-router";
import { notePictureFile } from "../reader-state.server";
import { requestReader, readerFailure } from "../reader.server";

export const Route = createFileRoute("/reader-note")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const reader = await requestReader(request);
        if (reader === null) {
          return new Response(readerFailure, { status: 401 });
        }
        const picture = Bun.file(notePictureFile(reader));
        if (!(await picture.exists())) {
          return new Response("No picture", { status: 404 });
        }
        return new Response(picture, {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, max-age=86400",
          },
        });
      },
    },
  },
});
