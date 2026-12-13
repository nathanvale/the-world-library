import { useRouter, useRouterState } from "@tanstack/react-router";
import type { BookFilter } from "./book-filter";

export type ChatRoute = {
  readonly more?: string;
  readonly filtered?: string;
  readonly format?: string;
  readonly language?: string;
};

const placesPattern = /^[\w-]{1,64}(?:,[\w-]{1,64}){0,19}$/;
const placePattern = /^[\w-]{1,64}$/;
const valuesPattern = /^[a-z0-9]{1,16}(?:,[a-z0-9]{1,16}){0,9}$/;

function matched(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function textOf(value: unknown): unknown {
  return Array.isArray(value) ? value.join(",") : value;
}

export function chatRoute(input: Record<string, unknown>): ChatRoute {
  const more = matched(textOf(input.more), placesPattern);
  const filtered = matched(input.filtered, placePattern);
  const format = matched(textOf(input.format), valuesPattern);
  const language = matched(textOf(input.language), valuesPattern);
  return {
    ...(more === undefined ? {} : { more }),
    ...(filtered === undefined || format === undefined || language === undefined
      ? {}
      : { filtered, format, language }),
  };
}

function listed(text: string | undefined): string[] {
  return text === undefined || text.length === 0 ? [] : text.split(",");
}

export function shownInFull(routed: ChatRoute, place: string): boolean {
  return listed(routed.more).includes(place);
}

export function withShownInFull(routed: ChatRoute, place: string): ChatRoute {
  const more = listed(routed.more).filter((shown) => shown !== place);
  return { ...routed, more: [...more, place].slice(-20).join(",") };
}

export function routeFilter(
  routed: ChatRoute,
  place: string,
): BookFilter | undefined {
  if (routed.filtered !== place) return undefined;
  return {
    formats: listed(routed.format),
    languages: listed(routed.language),
  };
}

export function withFilter(
  routed: ChatRoute,
  place: string,
  filter: BookFilter,
): ChatRoute {
  return {
    ...routed,
    filtered: place,
    format: filter.formats.join(","),
    language: filter.languages.join(","),
  };
}

export function useSaveInRoute(): (
  change: (now: ChatRoute) => ChatRoute,
) => void {
  const router = useRouter();
  return (change) => {
    if (!window.location.pathname.startsWith("/chat/")) return;
    const { parseSearch, stringifySearch } = router.options;
    const now = chatRoute(parseSearch(window.location.search));
    const next = stringifySearch(change(now));
    History.prototype.replaceState.call(
      window.history,
      window.history.state,
      "",
      `${window.location.pathname}${next}${window.location.hash}`,
    );
  };
}

export function useChatRoute(): ChatRoute {
  return chatRoute(
    useRouterState({ select: (state) => state.location.search }),
  );
}
