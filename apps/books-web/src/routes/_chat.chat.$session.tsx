import { createFileRoute, notFound } from "@tanstack/react-router";
import { readOpenChatOnce } from "../chat-read";

const sessionPattern = /^[\w-]{1,64}$/;

export const Route = createFileRoute("/_chat/chat/$session")({
  params: {
    parse: ({ session }) => {
      if (!sessionPattern.test(session)) throw notFound();
      return { session };
    },
  },
  loader: async ({ params }) => {
    const reading = readOpenChatOnce(params.session);
    if (reading === null) return null;
    const open = await reading;
    if (open === null) throw notFound();
    return open;
  },
  component: () => null,
});
