import { flushSync } from "react-dom";
import {
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type Chat, announcementFor, newMessagesFrom } from "./chat-thread";

const narrowQuery = "(max-width: 62em)";

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(narrowQuery);
    const follow = () => {
      setNarrow(query.matches);
    };
    follow();
    query.addEventListener("change", follow);
    return () => {
      query.removeEventListener("change", follow);
    };
  }, []);
  return narrow;
}

export function useEscape(active: boolean, onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const listen = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", listen);
    return () => {
      document.removeEventListener("keydown", listen);
    };
  }, [active]);
}

export function focusById(id: string): boolean {
  const target = document.getElementById(id);
  if (target === null) return false;
  target.focus();
  return document.activeElement === target;
}

function focusView(target: HTMLElement | null): boolean {
  if (target === null || !target.isConnected) return false;
  if (target.closest("[inert]") !== null) return false;
  if (!target.checkVisibility({ visibilityProperty: true })) return false;
  target.focus();
  return document.activeElement === target;
}

const announceAfter = 400;

export function useAnnouncement(
  chat: Chat,
  working: boolean,
  note: { readonly turn: number; readonly words: string } | null,
): string {
  const [words, setWords] = useState("");
  const seen = useRef<{ id: string; ids: Set<string> } | null>(null);
  const waiting = useRef<string[]>([]);

  useEffect(() => {
    const known = seen.current;
    if (known === null || known.id !== chat.id || known.ids.size === 0) {
      seen.current = {
        id: chat.id,
        ids: new Set(chat.messages.map((message) => message.id)),
      };
      waiting.current = [];
      return;
    }
    for (const message of newMessagesFrom(known.ids, chat.messages)) {
      known.ids.add(message.id);
      waiting.current.push(message.id);
    }
    if (working || waiting.current.length === 0) return;
    const later = setTimeout(() => {
      const ids = new Set(waiting.current);
      waiting.current = [];
      const spoken = announcementFor(
        chat.messages.filter((message) => ids.has(message.id)),
      );
      if (spoken.length > 0) setWords(spoken);
    }, announceAfter);
    return () => {
      clearTimeout(later);
    };
  }, [chat, working]);

  const turn = note?.turn ?? 0;
  const noted = note?.words ?? "";
  useEffect(() => {
    if (turn > 0) setWords(noted);
  }, [turn, noted]);

  return words;
}

const followSlack = 60;

export function threadFollow(box: {
  readonly scrollHeight: number;
  readonly scrollTop: number;
  readonly clientHeight: number;
}): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= followSlack;
}

function stillMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function settledMotion(): ScrollBehavior {
  return stillMotion() ? "instant" : "smooth";
}

const longestSettle = 600;

function atEnd(thread: HTMLElement): boolean {
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight <= 1;
}

export function placeKey(place: string): string {
  return `thread-place:${place}`;
}

function anchorCard(thread: HTMLElement): HTMLElement | null {
  const edge = thread.getBoundingClientRect();
  const hits = document.elementsFromPoint(
    edge.left + edge.width / 2,
    edge.top + 1,
  );
  for (const hit of hits) {
    const card = hit.closest<HTMLElement>(".book[id]");
    if (card !== null && thread.contains(card)) return card;
  }
  return null;
}

function savedPlace(thread: HTMLElement): string {
  if (atEnd(thread)) return "end";
  const top = String(Math.round(thread.scrollTop));
  const card = anchorCard(thread);
  if (card === null) return top;
  const offset =
    card.getBoundingClientRect().top - thread.getBoundingClientRect().top;
  return `${top}|${card.id}|${offset.toFixed(2)}`;
}

function placeTop(thread: HTMLElement, saved: string): number {
  const [top = "0", id, offset = "0"] = saved.split("|");
  const card = id === undefined ? null : document.getElementById(id);
  if (card === null || !thread.contains(card)) return Number(top);
  const from =
    card.getBoundingClientRect().top - thread.getBoundingClientRect().top;
  return Math.round(thread.scrollTop + from - Number(offset));
}

const readerMoveWindow = 1000;
const readerMoves = [
  "wheel",
  "touchstart",
  "touchmove",
  "keydown",
  "pointerdown",
  "focusin",
] as const;

function movesThread(event: Event): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if (event.type === "keydown")
    return target.closest("textarea, input") === null;
  if (event.type === "pointerdown" || event.type === "focusin") {
    return target.closest(".thread") !== null;
  }
  return true;
}

function useReaderMoves() {
  const at = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    const moved = (event: Event) => {
      if (movesThread(event)) at.current = performance.now();
    };
    for (const kind of readerMoves) {
      document.addEventListener(kind, moved, { capture: true, passive: true });
    }
    return () => {
      for (const kind of readerMoves) {
        document.removeEventListener(kind, moved, { capture: true });
      }
    };
  }, []);
  return {
    recently: () => performance.now() - at.current < readerMoveWindow,
  };
}

export function useThreadFollow(
  growth: string,
  restart: string,
  place: string,
) {
  const box = useRef<HTMLElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const restored = useRef("");
  const seen = useRef({ growth: "", restart: "" });
  const [away, setAway] = useState(false);
  const [fresh, setFresh] = useState(false);
  const readerMovedAt = useReaderMoves();
  const grewAt = useRef(Number.NEGATIVE_INFINITY);

  function follow(on: boolean) {
    following.current = on;
    const thread = box.current;
    if (thread !== null) thread.dataset.following = String(on);
  }

  function toEnd(behavior: ScrollBehavior) {
    const thread = box.current;
    if (thread === null) return;
    thread.scrollTo({ top: thread.scrollHeight, behavior });
  }

  function restoredPlace(thread: HTMLElement): boolean {
    const saved = window.sessionStorage.getItem(placeKey(place));
    if (saved === null || saved === "end") {
      restored.current = place;
      return false;
    }
    const top = placeTop(thread, saved);
    if (thread.scrollHeight - thread.clientHeight < top) return false;
    restored.current = place;
    delete thread.dataset.settling;
    thread.scrollTo({ top, behavior: "instant" });
    lastTop.current = thread.scrollTop;
    follow(thread.scrollHeight - thread.scrollTop - thread.clientHeight <= 1);
    setAway(!threadFollow(thread));
    return true;
  }

  useLayoutEffect(
    () => () => {
      restored.current = "";
    },
    [],
  );

  useLayoutEffect(() => {
    const thread = box.current;
    setFresh(false);
    if (thread !== null && restored.current !== place) {
      if (restoredPlace(thread)) return;
      if (restored.current !== place) {
        delete thread.dataset.settling;
        follow(false);
        thread.scrollTo({
          top: placeTop(
            thread,
            window.sessionStorage.getItem(placeKey(place)) ?? "0",
          ),
          behavior: "instant",
        });
        lastTop.current = thread.scrollTop;
        setAway(!threadFollow(thread));
        const giveUp = window.setTimeout(() => {
          restored.current = place;
        }, longestSettle);
        return () => {
          window.clearTimeout(giveUp);
        };
      }
    }
    follow(restart.length > 0);
    setAway(false);
    toEnd("instant");
  }, [restart]);

  useEffect(() => {
    const grew =
      seen.current.restart === restart && seen.current.growth !== growth;
    seen.current = { growth, restart };
    if (growth.length === 0) return;
    if (following.current) toEnd("instant");
    else if (grew) setFresh(true);
  }, [growth, restart]);

  useEffect(() => {
    const content = end.current?.parentElement;
    if (content === null || content === undefined) return;
    const watch = new ResizeObserver(() => {
      grewAt.current = performance.now();
      const thread = box.current;
      if (
        thread !== null &&
        restored.current !== place &&
        restoredPlace(thread)
      ) {
        return;
      }
      if (following.current) toEnd("instant");
      else {
        window.clearTimeout(nextFrame);
        nextFrame = window.setTimeout(() => {
          if (box.current !== null) setAway(!threadFollow(box.current));
        });
      }
    });
    let nextFrame = 0;
    watch.observe(content);
    return () => {
      window.clearTimeout(nextFrame);
      watch.disconnect();
    };
  }, [restart]);

  function onScroll() {
    const thread = box.current;
    if (thread === null) return;
    const movedUp = thread.scrollTop < lastTop.current - 1;
    const movedDown = thread.scrollTop > lastTop.current + 1;
    const justGrew = performance.now() - grewAt.current < readerMoveWindow;
    if (movedUp && following.current && justGrew && !readerMovedAt.recently()) {
      toEnd("instant");
      lastTop.current = thread.scrollTop;
      return;
    }
    lastTop.current = thread.scrollTop;
    if (movedUp) follow(threadFollow(thread));
    else if (movedDown) {
      follow(following.current || threadFollow(thread));
    }
    setAway(!following.current);
    if (following.current) setFresh(false);
    if (restored.current !== place) return;
    window.sessionStorage.setItem(placeKey(place), savedPlace(thread));
  }

  function onPress(event: MouseEvent) {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("button, summary") !== null
    ) {
      follow(false);
    }
  }

  function jumpToEnd() {
    follow(true);
    setAway(false);
    setFresh(false);
    toEnd(settledMotion());
  }

  return { box, end, onScroll, onPress, away, fresh, jumpToEnd };
}

export function focusSend(
  empty: boolean,
  change: () => void,
  focusAfter: string,
) {
  if (!empty) {
    change();
    return;
  }
  const still = stillMotion();
  const before = sendBoxTop(focusAfter);
  flushSync(change);
  focusById(focusAfter);
  if (!still && before !== null) glideFrom(focusAfter, before);
}

const boxGlide = {
  duration: 220,
  easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
} as const;
const threadFade = { duration: 250, easing: "ease-out" } as const;

function sendBox(focusAfter: string): HTMLElement | null {
  return document.getElementById(focusAfter)?.closest("form") ?? null;
}

function sendBoxTop(focusAfter: string): number | null {
  return sendBox(focusAfter)?.getBoundingClientRect().top ?? null;
}

function glideFrom(focusAfter: string, before: number) {
  const box = sendBox(focusAfter);
  if (box === null) return;
  const moved = before - box.getBoundingClientRect().top;
  if (Math.abs(moved) >= 1) {
    box.animate(
      [{ translate: `0 ${moved}px` }, { translate: "0 0" }],
      boxGlide,
    );
  }
  document
    .querySelector("section.thread")
    ?.animate([{ opacity: 0 }, { opacity: 1 }], threadFade);
}

export function useDrawer(narrow: boolean) {
  const [open, setOpen] = useState(false);
  const chatsRef = useRef<HTMLButtonElement>(null);
  const newChatRef = useRef<HTMLButtonElement>(null);
  function show() {
    flushSync(() => {
      setOpen(true);
    });
    newChatRef.current?.focus();
  }
  function close() {
    flushSync(() => {
      setOpen(false);
    });
    chatsRef.current?.focus();
  }
  return {
    open,
    modal: narrow && open,
    hidden: narrow && !open,
    chatsRef,
    newChatRef,
    show,
    close,
    toggle: open ? close : show,
    hide: () => {
      setOpen(false);
    },
  };
}

export function useBookView<Book>(
  narrow: boolean,
  titleId: string,
  fallbackId: string,
) {
  const [book, setBook] = useState<Book | undefined>(undefined);
  const trigger = useRef<HTMLElement | null>(null);
  function show(next: Book, before: () => void) {
    trigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    flushSync(() => {
      setBook(next);
      before();
    });
    focusById(titleId);
  }
  function close() {
    flushSync(() => {
      setBook(undefined);
    });
    if (!focusView(trigger.current)) focusById(fallbackId);
    trigger.current = null;
  }
  return {
    book,
    modal: narrow && book !== undefined,
    show,
    close,
    hide: () => {
      setBook(undefined);
    },
  };
}
