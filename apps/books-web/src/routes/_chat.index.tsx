import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/")({
  head: () => ({ meta: [{ title: "New chat · Bestie Books" }] }),
  component: () => null,
});
