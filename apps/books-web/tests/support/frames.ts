export type Frame = {
  readonly page: "chat" | "book" | "none";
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
    return document.querySelector(".thread[data-settling]") === null
      ? "chat"
      : "none";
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
      books: document.querySelectorAll("li.book:not([hidden])").length,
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
