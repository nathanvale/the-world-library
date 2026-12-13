import { flushSync } from "react-dom";
import {
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type Conversation,
  announcementFor,
  newMessagesFrom,
} from "./chat-thread";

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

export function useAnnouncement(
  conversation: Conversation,
  working: boolean,
  note: { readonly turn: number; readonly words: string } | null,
): string {
  const [words, setWords] = useState("");
  const seen = useRef<{ id: string; ids: Set<string> } | null>(null);
  const wasWorking = useRef(working);

  useEffect(() => {
    const ids = conversation.messages.map((message) => message.id);
    const known = seen.current;
    if (
      known === null ||
      known.id !== conversation.id ||
      known.ids.size === 0
    ) {
      seen.current = { id: conversation.id, ids: new Set(ids) };
      return;
    }
    const fresh = newMessagesFrom(known.ids, conversation.messages);
    for (const message of fresh) known.ids.add(message.id);
    const spoken = announcementFor(fresh);
    if (spoken.length > 0) setWords(spoken);
  }, [conversation]);

  const step = conversation.step;
  const opening =
    conversation.session !== null && conversation.messages.length === 0;

  useEffect(() => {
    if (opening) setWords("Opening the chat.");
  }, [opening]);
  useEffect(() => {
    if (working && !wasWorking.current) setWords("The librarian is looking.");
    wasWorking.current = working;
  }, [working]);

  useEffect(() => {
    if (working && step !== null) setWords(step);
  }, [working, step]);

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

function settledMotion(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth";
}

const longestSettle = 600;

export function placeKey(place: string): string {
  return `thread-place:${place}`;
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
    const top = Number(saved);
    if (thread.scrollHeight - thread.clientHeight < top) return false;
    restored.current = place;
    delete thread.dataset.settling;
    thread.scrollTo({ top, behavior: "instant" });
    lastTop.current = thread.scrollTop;
    following.current =
      thread.scrollHeight - thread.scrollTop - thread.clientHeight <= 1;
    setAway(!threadFollow(thread));
    return true;
  }

  useLayoutEffect(() => {
    const thread = box.current;
    setFresh(false);
    if (thread !== null && restored.current !== place) {
      if (restoredPlace(thread)) return;
      if (restored.current !== place) {
        thread.dataset.settling = "true";
        const giveUp = window.setTimeout(() => {
          if (restored.current === place) return;
          restored.current = place;
          delete thread.dataset.settling;
          following.current = false;
          thread.scrollTo({
            top: Number(window.sessionStorage.getItem(placeKey(place))),
            behavior: "instant",
          });
          lastTop.current = thread.scrollTop;
        }, longestSettle);
        return () => {
          window.clearTimeout(giveUp);
          delete thread.dataset.settling;
        };
      }
    }
    following.current = restart.length > 0;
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
      const thread = box.current;
      if (
        thread !== null &&
        restored.current !== place &&
        restoredPlace(thread)
      ) {
        return;
      }
      if (following.current) toEnd("instant");
      else if (box.current !== null) setAway(!threadFollow(box.current));
    });
    watch.observe(content);
    return () => watch.disconnect();
  }, [restart]);

  function onScroll() {
    const thread = box.current;
    if (thread === null) return;
    const movedUp = thread.scrollTop < lastTop.current - 1;
    const movedDown = thread.scrollTop > lastTop.current + 1;
    lastTop.current = thread.scrollTop;
    if (movedUp) following.current = threadFollow(thread);
    else if (movedDown) {
      following.current = following.current || threadFollow(thread);
    }
    setAway(!following.current);
    if (following.current) setFresh(false);
    if (restored.current !== place) return;
    window.sessionStorage.setItem(
      placeKey(place),
      String(Math.round(thread.scrollTop)),
    );
  }

  function onPress(event: MouseEvent) {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("button, summary") !== null
    ) {
      following.current = false;
    }
  }

  function jumpToEnd() {
    following.current = true;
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
  const settle = () => {
    flushSync(change);
    focusById(focusAfter);
  };
  if ("startViewTransition" in document) document.startViewTransition(settle);
  else settle();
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
