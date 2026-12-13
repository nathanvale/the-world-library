import { createFileRoute, notFound } from "@tanstack/react-router";
import { chatRoute } from "../chat-route";
import { serverRead } from "../server-read";

const sessionPattern = /^[\w-]{1,64}$/;

export const Route = createFileRoute("/_chat/chat/$session")({
  validateSearch: chatRoute,
  params: {
    parse: ({ session }) => {
      if (!sessionPattern.test(session)) throw notFound();
      return { session };
    },
  },
  loader: async ({ context, params }) => {
    const [open, chats] = await Promise.all([
      context.queryClient.query(serverRead.chat(params.session)),
      context.queryClient.query(serverRead.chats),
    ]);
    if (open === null) throw notFound();
    return {
      title:
        chats.find((chat) => chat.session === params.session)?.title ?? "Chat",
    };
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.title ?? "Chat"} · Bestie Books` }],
  }),
  component: () => null,
});
