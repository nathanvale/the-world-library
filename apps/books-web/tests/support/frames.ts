import { type Page, chromium, webkit } from "playwright-core";

type Frame = {
  readonly page: "chat" | "book" | "hidden" | "none";
  readonly url: string;
  readonly title: string | null;
  readonly greeting: string | null;
  readonly messages: number;
  readonly books: number;
  readonly chats: number;
  readonly waiting: number;
  readonly busy: number;
  readonly fromEnd: number | null;
  readonly dialog: boolean;
  readonly size: string | null;
};

declare global {
  interface Window {
    readonly readFrames: () => Frame[];
    readonly frameNow: () => Frame;
  }
}

export function recordFrames() {
  const text = (selector: string) =>
    document.querySelector(selector)?.textContent?.trim().slice(0, 60) ?? null;
  const pageNow = (): Frame["page"] => {
    if (document.querySelector("main.work-page") !== null) return "book";
    if (document.querySelector(".reader") === null) return "none";
    if (document.querySelector("section.thread") === null) return "hidden";
    if (document.querySelector(".thread[data-settling]") === null) {
      return "chat";
    }
    return document.readyState === "loading" ? "none" : "hidden";
  };
  const frameNow = (): Frame => {
    const thread = document.querySelector("section.thread");
    const dialog = document.querySelector("dialog.reader-card");
    return {
      page: pageNow(),
      url: location.pathname,
      title: text("#chat-title") ?? text(".work-title"),
      greeting: text(".welcome h2"),
      messages:
        document.querySelector(".messages:not(.skeleton)")?.children.length ??
        0,
      books: [...document.querySelectorAll("li.book")].filter(
        (book) => book.closest("[hidden]") === null,
      ).length,
      chats: document.querySelectorAll(".side-list:not(.skeleton) li").length,
      waiting: document.querySelectorAll(".enrichment-waiting").length,
      busy: document.querySelectorAll('[aria-busy="true"]').length,
      fromEnd:
        thread === null
          ? null
          : Math.round(
              thread.scrollHeight - thread.scrollTop - thread.clientHeight,
            ),
      dialog: dialog instanceof HTMLDialogElement && dialog.open,
      size:
        document
          .querySelector("[data-text-size]")
          ?.getAttribute("data-text-size") ?? null,
    };
  };
  const frames: Frame[] = [];
  let last = "";
  const tick = () => {
    if (document.body !== null) {
      const frame = frameNow();
      const key = JSON.stringify(frame);
      if (key !== last) {
        last = key;
        frames.push(frame);
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readFrames" | "frameNow"> = {
    readFrames: () => frames.splice(0),
    frameNow,
  };
  Object.assign(window, recorded);
}

declare global {
  interface Window {
    readonly readGlides: () => string[];
  }
}

export function recordGlides() {
  const glides = new Set<string>();
  const tick = () => {
    for (const animation of document.getAnimations()) {
      const { effect } = animation;
      const pseudo =
        effect instanceof KeyframeEffect ? (effect.pseudoElement ?? "") : "";
      const glide = /^::view-transition-group\((work-[a-z]+)\)$/.exec(pseudo);
      if (glide?.[1] !== undefined) glides.add(glide[1]);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readGlides"> = {
    readGlides: () => {
      const read = [...glides].sort();
      glides.clear();
      return read;
    },
  };
  Object.assign(window, recorded);
}

declare global {
  interface Window {
    readonly readTransitions: () => number;
  }
}

export function countTransitions() {
  let started = 0;
  const start = Document.prototype.startViewTransition;
  if (typeof start === "function") {
    Object.defineProperty(Document.prototype, "startViewTransition", {
      configurable: true,
      writable: true,
      value: function counted(this: Document, ...given: unknown[]) {
        started += 1;
        return Reflect.apply(start, this, given);
      },
    });
  }
  const recorded: Pick<Window, "readTransitions"> = {
    readTransitions: () => started,
  };
  Object.assign(window, recorded);
}

export const devices = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
} as const;

type Launch = { readonly ignoreDefaultArgs?: string[] };

export const engines = {
  chromium: (launch: Launch = {}) =>
    chromium.launch({ channel: "chrome", headless: true, ...launch }),
  webkit: (launch: Launch = {}) => webkit.launch({ headless: true, ...launch }),
} as const;

export type Engine = keyof typeof engines;
export type Device = keyof typeof devices;

export const runs = (Object.keys(engines) as Engine[]).flatMap((engine) =>
  (Object.keys(devices) as Device[]).map(
    (device): readonly [Engine, Device] => [engine, device],
  ),
);

export function readFrames(page: Page): Promise<Frame[]> {
  return page.evaluate(() =>
    window.readFrames().filter((frame) => frame.page !== "none"),
  );
}

export function frameNow(page: Page): Promise<Frame> {
  return page.evaluate(() => window.frameNow());
}

function same(a: Frame, b: Frame): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function samePage(a: Frame, b: Frame): boolean {
  return a.page === b.page && a.title === b.title;
}

export function wrongWhileLoading(frames: readonly Frame[]): Frame[] {
  const end = frames.at(-1);
  return end === undefined ? [] : frames.filter((frame) => !same(frame, end));
}

export function wrongBetween(frames: readonly Frame[], from: Frame): Frame[] {
  const end = frames.at(-1);
  if (end === undefined) return [];
  return frames.filter((frame) =>
    samePage(frame, end) ? !same(frame, end) : !samePage(frame, from),
  );
}

declare global {
  interface Window {
    readonly readMovedGroups: () => number;
    readonly readRisen: () => number;
  }
}

export function recordMovedGroups() {
  const moved = new Set<Animation>();
  const own = /^::view-transition-group\((?!root|dock|top-ground)/;
  const tick = () => {
    for (const animation of document.getAnimations()) {
      const { effect } = animation;
      const pseudo =
        effect instanceof KeyframeEffect ? effect.pseudoElement : null;
      if (pseudo !== null && own.test(pseudo)) moved.add(animation);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readMovedGroups"> = {
    readMovedGroups: () => moved.size,
  };
  Object.assign(window, recorded);
}

export function recordRisen() {
  let risen = 0;
  const tick = () => {
    for (const animation of document.getAnimations()) {
      if (
        animation instanceof CSSAnimation &&
        animation.animationName === "book-arrive"
      )
        risen += 1;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const recorded: Pick<Window, "readRisen"> = { readRisen: () => risen };
  Object.assign(window, recorded);
}
