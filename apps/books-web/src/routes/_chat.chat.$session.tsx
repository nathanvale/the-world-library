import { createFileRoute, notFound } from "@tanstack/react-router";
import { serverRead } from "../server-read";

const sessionPattern = /^[\w-]{1,64}$/;

export const Route = createFileRoute("/_chat/chat/$session")({
  params: {
    parse: ({ session }) => {
      if (!sessionPattern.test(session)) throw notFound();
      return { session };
    },
  },
  loader: async ({ context, params }) => {
    const open = await context.queryClient.query(
      serverRead.chat(params.session),
    );
    if (open === null) throw notFound();
  },
  component: () => null,
});
