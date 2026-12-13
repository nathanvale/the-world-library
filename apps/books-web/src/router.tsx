import { QueryClient } from "@tanstack/react-query";
import { type ParsedLocation, createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { routeTree } from "./routeTree.gen";

const workPath = /^\/works\//;

function workMove(move: {
  readonly fromLocation?: ParsedLocation;
  readonly toLocation: ParsedLocation;
}): string[] | false {
  const from = workPath.test(move.fromLocation?.pathname ?? "");
  const to = workPath.test(move.toLocation.pathname);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return from !== to && !still ? ["work"] : false;
}

function historyMorph(): { types: typeof workMove } | false {
  if (typeof window === "undefined") return false;
  return CSS.supports("selector(:active-view-transition-type(work))")
    ? { types: workMove }
    : false;
}

export function getRouter() {
  const queryClient = new QueryClient();
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    context: { queryClient },
    defaultViewTransition: historyMorph(),
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
  });
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
}
