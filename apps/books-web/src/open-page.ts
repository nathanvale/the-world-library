import { useLocation } from "@tanstack/react-router";
import { useEffect } from "react";

const openPages = new Set<string>();

export function usePageKey(): string {
  return useLocation({
    select: (location) => location.state.__TSR_key ?? location.href,
  });
}

export function pageOpen(key: string): boolean {
  return openPages.has(key);
}

export function useOpenPage() {
  const key = usePageKey();
  useEffect(() => {
    openPages.add(key);
  }, [key]);
}
