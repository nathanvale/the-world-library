import { describe, expect, test } from "bun:test";
import {
  type BookFetchState,
  createBookFetch,
  fetchEventLine,
  fetchWords,
  parseFetchEvent,
  readerView,
} from "../src/book-fetch";

const rerun = "rerun: bun test apps/books-web/tests/book-fetch.test.ts";
const md5 = "04cefa6a0000000000000000000000aa";
const route = `/books/${md5}?name=books-web-breath-04cefa6a.epub&as=save`;
const wanted = { md5, route, save: true };
const couldNot =
  "This book could not be fetched just now. Try again in a minute. If it fails again, ask the librarian for a different copy.";

function settled(fetches: ReturnType<typeof createBookFetch>) {
  return new Promise<void>((resolve) => {
    if (fetches.stateOf(md5).kind !== "waiting") resolve();
    const stop = fetches.subscribe(() => {
      if (fetches.stateOf(md5).kind === "waiting") return;
      stop();
      resolve();
    });
  });
}

function library() {
  const asked: { route: string; signal: AbortSignal }[] = [];
  const saved: string[] = [];
  const timers: { run: () => void; ms: number; stopped: boolean }[] = [];
  const answers: ((response: Response | Error) => void)[] = [];
  const fetches = createBookFetch({
    fetch: (asking, signal) => {
      asked.push({ route: asking, signal });
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(new DOMException("stopped", "AbortError"));
        });
        answers.push((answer) => {
          if (answer instanceof Error) reject(answer);
          else resolve(answer);
        });
      });
    },
    later: (run, ms) => {
      const timer = { run, ms, stopped: false };
      timers.push(timer);
      return () => {
        timer.stopped = true;
      };
    },
    save: (saving) => {
      saved.push(saving);
    },
  });
  async function answer(reply: Response | Error) {
    answers.shift()?.(reply);
    await settled(fetches);
  }
  const lines = (...events: Parameters<typeof fetchEventLine>[0][]) =>
    new Response(events.map(fetchEventLine).join(""));
  return { fetches, asked, saved, timers, answer, lines };
}

describe("fetching a book for the reader", () => {
  test("a tap shows waiting at once, before the Mini has answered", () => {
    const { fetches, asked } = library();
    fetches.start(wanted);
    expect(
      { state: fetches.stateOf(md5), asked: asked.map((each) => each.route) },
      rerun,
    ).toEqual({
      state: { kind: "waiting", slow: false },
      asked: [route.replace("as=save", "as=ready")],
    });
  });

  test("a second tap while waiting starts no second fetch", () => {
    const { fetches, asked } = library();
    fetches.start(wanted);
    fetches.start(wanted);
    fetches.start({ ...wanted, save: false });
    expect(asked.length, rerun).toBe(1);
  });

  test("when the book is ready it is saved once, through the plain save route", async () => {
    const { fetches, saved, answer, lines } = library();
    fetches.start(wanted);
    await answer(
      lines({ kind: "started" }, { kind: "ready", sizeBytes: 2_049_548 }),
    );
    expect({ state: fetches.stateOf(md5), saved }, rerun).toEqual({
      state: { kind: "done", saved: true },
      saved: [route],
    });
  });

  test("a book fetched for reading is ready but not saved", async () => {
    const { fetches, saved, answer, lines } = library();
    fetches.start({ ...wanted, save: false });
    await answer(lines({ kind: "ready", sizeBytes: 9 }));
    expect({ state: fetches.stateOf(md5), saved }, rerun).toEqual({
      state: { kind: "done", saved: false },
      saved: [],
    });
  });

  test("a refusal shows the Mini's plain message and saves nothing", async () => {
    const { fetches, saved, answer, lines } = library();
    fetches.start(wanted);
    await answer(
      lines({ kind: "started" }, { kind: "failed", message: "Gone." }),
    );
    expect({ state: fetches.stateOf(md5), saved }, rerun).toEqual({
      state: { kind: "failed", message: "Gone." },
      saved: [],
    });
  });

  test("an error page, a stream with no verdict and a dropped connection each fail plainly", async () => {
    const seen: BookFetchState[] = [];
    for (const reply of [
      new Response("Bad gateway", { status: 502 }),
      new Response(fetchEventLine({ kind: "started" })),
      new TypeError("Load failed"),
    ]) {
      const { fetches, saved, answer } = library();
      fetches.start(wanted);
      await answer(reply);
      expect(saved, rerun).toEqual([]);
      seen.push(fetches.stateOf(md5));
    }
    const failed: BookFetchState = { kind: "failed", message: couldNot };
    expect(seen, rerun).toEqual([failed, failed, failed]);
  });

  test("a ready line inside an error page is not believed", async () => {
    const { fetches, saved, answer } = library();
    fetches.start(wanted);
    await answer(
      new Response(fetchEventLine({ kind: "ready", sizeBytes: 1 }), {
        status: 502,
      }),
    );
    expect({ kind: fetches.stateOf(md5).kind, saved }, rerun).toEqual({
      kind: "failed",
      saved: [],
    });
  });

  test("cancel stops the request, returns to idle and never saves", async () => {
    const { fetches, asked, saved } = library();
    fetches.start(wanted);
    fetches.cancel(md5);
    await settled(fetches);
    expect(
      {
        state: fetches.stateOf(md5),
        stopped: asked[0]?.signal.aborted,
        saved,
      },
      rerun,
    ).toEqual({ state: { kind: "idle" }, stopped: true, saved: [] });
  });

  test("after 10 seconds of waiting it says so; once done, the timer is stopped", async () => {
    const { fetches, timers, answer, lines } = library();
    fetches.start(wanted);
    timers[0]?.run();
    const slow = fetches.stateOf(md5);
    await answer(lines({ kind: "ready", sizeBytes: 9 }));
    expect(
      { slow, ms: timers[0]?.ms, stopped: timers[0]?.stopped },
      rerun,
    ).toEqual({
      slow: { kind: "waiting", slow: true },
      ms: 10_000,
      stopped: true,
    });
  });

  test("a late timer cannot turn a finished book back to waiting", async () => {
    const { fetches, timers, answer, lines } = library();
    fetches.start(wanted);
    await answer(lines({ kind: "ready", sizeBytes: 9 }));
    timers[0]?.run();
    expect(fetches.stateOf(md5).kind, rerun).toBe("done");
  });

  test("a tap after a failure fetches again", async () => {
    const { fetches, asked, answer } = library();
    fetches.start(wanted);
    await answer(new TypeError("Load failed"));
    fetches.start(wanted);
    expect(
      { asked: asked.length, kind: fetches.stateOf(md5).kind },
      rerun,
    ).toEqual({ asked: 2, kind: "waiting" });
  });

  test("a book already on the Mini is saved straight away, with no new fetch", async () => {
    const { fetches, asked, saved, answer, lines } = library();
    fetches.start({ ...wanted, save: false });
    await answer(lines({ kind: "ready", sizeBytes: 9 }));
    fetches.start(wanted);
    expect(
      { asked: asked.length, saved, state: fetches.stateOf(md5) },
      rerun,
    ).toEqual({
      asked: 1,
      saved: [route],
      state: { kind: "done", saved: true },
    });
  });

  test("each change is told to whoever is watching, and no longer once they stop", async () => {
    const { fetches, answer, lines } = library();
    const kinds: string[] = [];
    const stop = fetches.subscribe(() => {
      kinds.push(fetches.stateOf(md5).kind);
    });
    fetches.start(wanted);
    await answer(lines({ kind: "ready", sizeBytes: 9 }));
    stop();
    fetches.start(wanted);
    expect(kinds, rerun).toEqual(["waiting", "done"]);
  });

  test("books are kept apart", () => {
    const { fetches } = library();
    fetches.start(wanted);
    expect(fetches.stateOf("f".repeat(32)), rerun).toEqual({ kind: "idle" });
  });
});

describe("the lines the Mini sends while it fetches", () => {
  test("each event survives the trip as one line", () => {
    const events = [
      { kind: "started" },
      { kind: "ready", sizeBytes: 42 },
      { kind: "failed", message: 'A "quoted"\nmessage' },
    ] as const;
    expect(
      events.map((event) => parseFetchEvent(fetchEventLine(event))),
      rerun,
    ).toEqual([...events]);
    expect(
      events.every((event) => fetchEventLine(event).endsWith("\n")),
      rerun,
    ).toBe(true);
  });

  test("anything else is ignored", () => {
    const junk = [
      "",
      "<html>",
      "null",
      '{"kind":"ready"}',
      '{"kind":"failed","message":7}',
      '{"kind":"finished"}',
    ];
    expect(junk.map(parseFetchEvent), rerun).toEqual(junk.map(() => null));
  });
});

describe("the words on the download control", () => {
  test("each state has its own label, and only waiting is busy", () => {
    const states: BookFetchState[] = [
      { kind: "idle" },
      { kind: "waiting", slow: false },
      { kind: "waiting", slow: true },
      { kind: "done", saved: true },
      { kind: "done", saved: false },
      { kind: "failed", message: "Gone." },
    ];
    expect(
      states.map((state) => fetchWords(state, "Download")),
      rerun,
    ).toEqual([
      { label: "Download", busy: false, note: "" },
      { label: "Fetching…", busy: true, note: "" },
      {
        label: "Still fetching…",
        busy: true,
        note: "Large books can take a little longer.",
      },
      { label: "Downloaded", busy: false, note: "" },
      { label: "Download", busy: false, note: "" },
      { label: "Try again", busy: false, note: "Gone." },
    ]);
  });
});

describe("what the reading pane shows", () => {
  const phases = (drawn: boolean) =>
    (
      [
        { kind: "idle" },
        { kind: "waiting", slow: false },
        { kind: "waiting", slow: true },
        { kind: "done", saved: false },
        { kind: "failed", message: "Gone." },
      ] satisfies BookFetchState[]
    ).map((state) => readerView(state, drawn));

  test("it is loading from the moment it opens until the first page is drawn", () => {
    const loading = {
      kind: "loading" as const,
      spoken: "Loading this book.",
      note: "",
      frame: false,
    };
    expect(phases(false), rerun).toEqual([
      loading,
      loading,
      { ...loading, note: "Large books can take a little longer." },
      { ...loading, frame: true },
      { kind: "failed", spoken: "Gone.", note: "", frame: false },
    ]);
  });

  test("once the page is drawn the loading state goes, and says nothing more", () => {
    expect(phases(true)[3], rerun).toEqual({
      kind: "shown",
      spoken: "",
      note: "",
      frame: true,
    });
  });

  test("a page drawn for an earlier book does not hide a failure or a new wait", () => {
    expect([phases(true)[1]?.kind, phases(true)[4]?.kind], rerun).toEqual([
      "loading",
      "failed",
    ]);
  });
});
