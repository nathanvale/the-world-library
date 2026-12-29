import { type ReactNode, useEffect } from "react";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import type { ChatState } from "../chat-state";
import { readTextSize } from "../reader-server";
import { useOpenPage } from "../open-page";
import "../styles.css";

export const Route = createRootRouteWithContext<{
  readonly queryClient: QueryClient;
  readonly chatState: ChatState;
}>()({
  loader: () => readTextSize(),
  staleTime: Number.POSITIVE_INFINITY,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "color-scheme", content: "light dark" },
      { name: "text-scale", content: "scale" },
      {
        name: "theme-color",
        content: "#ffffff",
        media: "(prefers-color-scheme: light)",
      },
      {
        name: "theme-color",
        content: "#000000",
        media: "(prefers-color-scheme: dark)",
      },
      { title: "Bestie Books" },
      { name: "apple-mobile-web-app-title", content: "Bestie Books" },
    ],
  }),
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
});

const pressable = "button, a[href], summary";
const letGo = ["pointerup", "pointercancel", "dragstart"] as const;

function holdUntilLetGo(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  const held =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>(pressable)
      : null;
  if (held === null || held.matches(":disabled, [aria-disabled='true']")) {
    return;
  }
  held.dataset.pressed = "";
  const release = () => {
    delete held.dataset.pressed;
    for (const kind of letGo) removeEventListener(kind, release, true);
  };
  for (const kind of letGo) addEventListener(kind, release, true);
}

function useHeldControls() {
  useEffect(() => {
    addEventListener("pointerdown", holdUntilLetGo, {
      capture: true,
      passive: true,
    });
    return () => {
      removeEventListener("pointerdown", holdUntilLetGo, true);
    };
  }, []);
}

function RootDocument({ children }: { readonly children: ReactNode }) {
  useHeldControls();
  useOpenPage();
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
