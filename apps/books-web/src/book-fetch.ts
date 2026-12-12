export type BookFetchEvent =
  | { readonly kind: "started" }
  | { readonly kind: "ready"; readonly sizeBytes: number }
  | { readonly kind: "failed"; readonly message: string };

export type BookFetchState =
  | { readonly kind: "idle" }
  | { readonly kind: "waiting"; readonly slow: boolean }
  | { readonly kind: "done"; readonly saved: boolean }
  | { readonly kind: "failed"; readonly message: string };

type BookFetchPorts = {
  readonly fetch: (route: string, signal: AbortSignal) => Promise<Response>;
  readonly later: (run: () => void, ms: number) => () => void;
  readonly save: (route: string) => void;
};

type BookFetchWanted = {
  readonly md5: string;
  readonly route: string;
  readonly save: boolean;
};

export const fetchFailedText =
  "This book could not be fetched just now. Try again in a minute. If it fails again, ask the librarian for a different copy.";

const slowAfterMs = 10_000;
const slowNote = "Large books can take a little longer.";
const idle: BookFetchState = { kind: "idle" };

export function fetchEventLine(event: BookFetchEvent): string {
  return `${JSON.stringify(event)}\n`;
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function parseFetchEvent(line: string): BookFetchEvent | null {
  const value = parsed(line);
  if (typeof value !== "object" || value === null) return null;
  const kind: unknown = Reflect.get(value, "kind");
  const sizeBytes: unknown = Reflect.get(value, "sizeBytes");
  const message: unknown = Reflect.get(value, "message");
  if (kind === "started") return { kind };
  if (kind === "ready" && typeof sizeBytes === "number") {
    return { kind, sizeBytes };
  }
  if (kind === "failed" && typeof message === "string") {
    return { kind, message };
  }
  return null;
}

function readyRoute(route: string): string {
  return route.replace(/([?&])as=(save|read)\b/, "$1as=ready");
}

async function verdict(response: Response): Promise<BookFetchState> {
  const failed: BookFetchState = { kind: "failed", message: fetchFailedText };
  if (!response.ok) return failed;
  const events = (await response.text()).split("\n").map(parseFetchEvent);
  const last = events.findLast((event) => event !== null);
  if (last?.kind === "ready") return { kind: "done", saved: false };
  return last?.kind === "failed"
    ? { kind: "failed", message: last.message }
    : failed;
}

export function createBookFetch(ports: BookFetchPorts) {
  const states = new Map<string, BookFetchState>();
  const stops = new Map<string, () => void>();
  const watchers = new Set<() => void>();

  function stateOf(md5: string): BookFetchState {
    return states.get(md5) ?? idle;
  }

  function set(md5: string, state: BookFetchState) {
    states.set(md5, state);
    for (const watcher of watchers) watcher();
  }

  function saved(wanted: BookFetchWanted) {
    set(wanted.md5, { kind: "done", saved: true });
    ports.save(wanted.route);
  }

  async function fetched(wanted: BookFetchWanted, signal: AbortSignal) {
    try {
      return await verdict(await ports.fetch(readyRoute(wanted.route), signal));
    } catch {
      const failed: BookFetchState = {
        kind: "failed",
        message: fetchFailedText,
      };
      return signal.aborted ? idle : failed;
    }
  }

  async function run(wanted: BookFetchWanted) {
    const { md5 } = wanted;
    const stopper = new AbortController();
    const stopTimer = ports.later(() => {
      if (stateOf(md5).kind === "waiting") {
        set(md5, { kind: "waiting", slow: true });
      }
    }, slowAfterMs);
    stops.set(md5, () => {
      stopper.abort();
    });
    set(md5, { kind: "waiting", slow: false });
    const state = await fetched(wanted, stopper.signal);
    stopTimer();
    stops.delete(md5);
    if (state.kind === "done" && wanted.save) saved(wanted);
    else set(md5, state);
  }

  return {
    stateOf,
    subscribe(watcher: () => void): () => void {
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    start(wanted: BookFetchWanted): void {
      const { kind } = stateOf(wanted.md5);
      if (kind === "waiting") return;
      if (kind === "done") {
        if (wanted.save) saved(wanted);
        return;
      }
      void run(wanted);
    },
    cancel(md5: string): void {
      stops.get(md5)?.();
    },
  };
}

export function fetchWords(
  state: BookFetchState,
  plain: string,
): { readonly label: string; readonly busy: boolean; readonly note: string } {
  if (state.kind === "waiting") {
    return state.slow
      ? {
          label: "Still fetching…",
          busy: true,
          note: slowNote,
        }
      : { label: "Fetching…", busy: true, note: "" };
  }
  if (state.kind === "failed") {
    return { label: "Try again", busy: false, note: state.message };
  }
  return {
    label: state.kind === "done" && state.saved ? "Downloaded" : plain,
    busy: false,
    note: "",
  };
}

export function readerView(
  state: BookFetchState,
  drawn: boolean,
): {
  readonly kind: "loading" | "shown" | "failed";
  readonly spoken: string;
  readonly note: string;
  readonly frame: boolean;
} {
  if (state.kind === "failed") {
    return { kind: "failed", spoken: state.message, note: "", frame: false };
  }
  const frame = state.kind === "done";
  if (frame && drawn) return { kind: "shown", spoken: "", note: "", frame };
  return {
    kind: "loading",
    spoken: "Loading this book.",
    note: state.kind === "waiting" && state.slow ? slowNote : "",
    frame,
  };
}
