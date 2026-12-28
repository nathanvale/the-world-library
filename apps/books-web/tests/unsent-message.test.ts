import { describe, expect, test } from "bun:test";
import {
  type SendResult,
  type UnsentMessage,
  createUnsentMessages,
} from "../src/unsent-message";

const rerun = "rerun: bun test apps/books-web/tests/unsent-message.test.ts";

type ChatName = "gardens" | "rivers" | "new-chat";

const savedChats = ["gardens", "rivers"] as const;
const allChats: readonly ChatName[] = [...savedChats, "new-chat"];

type Attempt = {
  readonly chat: ChatName;
  readonly text: string;
  readonly outcome: SendResult;
};

function createHarness(initial: ChatName = "gardens") {
  const newChatStartId = "chat-0";
  const newChatSession = "session-new";
  let promoted = false;
  let open: ChatName = initial;

  function chatIdentity(name: ChatName): string {
    if (name !== "new-chat") return name;
    return promoted ? startedAs(newChatSession) : newChatStartId;
  }

  function startedAs(session: string): string {
    return session === newChatSession ? newChatStartId : session;
  }

  const store = createUnsentMessages(chatIdentity(initial));
  let inFlight: {
    readonly chat: ChatName;
    readonly message: UnsentMessage;
  } | null = null;
  const attempts: Attempt[] = [];

  function openChat(next: ChatName): void {
    open = next;
    store.opened(chatIdentity(next));
  }

  function type(text: string): void {
    store.write(text);
  }

  function appendWord(word: string): void {
    const current = store.read();
    store.write(current.length === 0 ? word : `${current} ${word}`);
  }

  function pressEnter(): "busy" | "empty" | "started" {
    if (inFlight !== null) return "busy";
    const taken = store.takeWritten();
    if (taken === null) return "empty";
    inFlight = { chat: open, message: taken };
    return "started";
  }

  function pressEnterRaceBusy(): void {
    const taken = store.takeWritten();
    if (taken === null) return;
    attempts.push({ chat: open, text: taken.text, outcome: "busy" });
    store.ended(taken, "busy");
  }

  function tapIdea(text: string): "busy" | "empty" | "started" {
    if (inFlight !== null) return "busy";
    const taken = store.takeAsked(text);
    if (taken === null) return "empty";
    inFlight = { chat: open, message: taken };
    return "started";
  }

  function settle(outcome: "sent" | "failed"): boolean {
    if (inFlight === null) return false;
    const current = inFlight;
    inFlight = null;
    if (outcome === "sent" && current.chat === "new-chat") {
      promoted = true;
      store.opened(chatIdentity(open));
    }
    attempts.push({
      chat: current.chat,
      text: current.message.text,
      outcome,
    });
    store.ended(current.message, outcome);
    return true;
  }

  function promoteNewChat(): void {
    promoted = true;
    store.opened(chatIdentity(open));
  }

  return {
    attempts,
    box: () => store.read(),
    chat: () => open,
    busy: () => inFlight !== null,
    promoted: () => promoted,
    openChat,
    type,
    appendWord,
    pressEnter,
    pressEnterRaceBusy,
    tapIdea,
    settle,
    promoteNewChat,
  };
}

describe("unsent messages", () => {
  test("several failed messages return oldest first and whole", () => {
    const harness = createHarness("gardens");
    harness.type("a funny book about penguins");
    expect(harness.pressEnter(), rerun).toBe("started");
    harness.type("a cosy mystery with cats");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a cosy mystery with cats");

    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a funny book about penguins");

    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("sent"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a cosy mystery with cats");

    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("sent"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("");
  });

  test("an edited failed message goes back to waiting for its own chat when left", () => {
    const harness = createHarness("gardens");
    harness.type("a gentle book about owls");
    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a gentle book about owls");

    harness.type("a gentle book about snowy owls");
    harness.openChat("rivers");
    expect(harness.box(), rerun).toBe("");

    harness.openChat("gardens");
    expect(harness.box(), rerun).toBe("a gentle book about snowy owls");
  });

  test("words typed and never sent stay in the box when another chat opens", () => {
    const harness = createHarness("gardens");
    harness.type("a travel book about trains");
    harness.openChat("rivers");
    expect(harness.box(), rerun).toBe("a travel book about trains");
  });

  test("a failed message returns to a new chat after it gains its session", () => {
    const harness = createHarness("new-chat");
    harness.type("a funny book about otters");
    expect(harness.pressEnter(), rerun).toBe("started");
    harness.promoteNewChat();
    harness.openChat("rivers");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("");

    harness.openChat("new-chat");
    expect(harness.box(), rerun).toBe("a funny book about otters");
  });

  test("a send refused as busy keeps its words", () => {
    const harness = createHarness("gardens");
    harness.type("a quiet novel about baking");
    harness.pressEnterRaceBusy();
    expect(harness.box(), rerun).toBe("a quiet novel about baking");
    harness.openChat("rivers");
    expect(harness.box(), rerun).toBe("a quiet novel about baking");
  });

  test("tapping an idea while busy does nothing", () => {
    const harness = createHarness("gardens");
    harness.type("a winter story by the sea");
    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.tapIdea("a short history of tea"), rerun).toBe("busy");
    expect(harness.box(), rerun).toBe("");
    expect(harness.settle("sent"), rerun).toBe(true);
    expect(harness.attempts, rerun).toEqual([
      { chat: "gardens", text: "a winter story by the sea", outcome: "sent" },
    ]);

    const store = createUnsentMessages("gardens");
    const asked = store.takeAsked("a short history of tea");
    expect(asked, rerun).not.toBeNull();
    if (asked !== null) store.ended(asked, "busy");
    expect(store.read(), rerun).toBe("");
    store.opened("rivers");
    store.opened("gardens");
    expect(store.read(), rerun).toBe("");
  });

  test("emptying a failed message detaches it from its old chat", () => {
    const harness = createHarness("gardens");
    harness.type("a funny book about penguins");
    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("failed"), rerun).toBe(true);
    harness.type("");
    harness.type("a fresh book idea");
    harness.openChat("rivers");
    expect(harness.box(), rerun).toBe("a fresh book idea");
  });

  test("a failed message that is retried and fails again keeps its first place among several", () => {
    const harness = createHarness("gardens");
    harness.type("a funny book about penguins");
    expect(harness.pressEnter(), rerun).toBe("started");
    harness.type("a cosy mystery with cats");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a cosy mystery with cats");

    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a funny book about penguins");

    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("failed"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a funny book about penguins");

    expect(harness.pressEnter(), rerun).toBe("started");
    expect(harness.settle("sent"), rerun).toBe(true);
    expect(harness.box(), rerun).toBe("a cosy mystery with cats");
  });

  test("a send refused as busy with newer words or another chat open keeps its words for its own chat", () => {
    const newerBox = createUnsentMessages("gardens");
    newerBox.write("a quiet novel about baking");
    const first = newerBox.takeWritten();
    expect(first, rerun).not.toBeNull();
    newerBox.write("a newer idea about sailing");
    if (first !== null) newerBox.ended(first, "busy");
    expect(newerBox.read(), rerun).toBe("a newer idea about sailing");
    const second = newerBox.takeWritten();
    expect(second, rerun).not.toBeNull();
    if (second !== null) newerBox.ended(second, "sent");
    expect(newerBox.read(), rerun).toBe("a quiet novel about baking");

    const switched = createUnsentMessages("gardens");
    switched.write("a field guide to ferns");
    const held = switched.takeWritten();
    expect(held, rerun).not.toBeNull();
    switched.opened("rivers");
    if (held !== null) switched.ended(held, "busy");
    expect(switched.read(), rerun).toBe("");
    switched.opened("gardens");
    expect(switched.read(), rerun).toBe("a field guide to ferns");
  });
});

function dice(seed: number) {
  let state = seed;
  return (sides: number): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state % sides;
  };
}

function wordsIn(text: string): string[] {
  return text.split(" ").filter((word) => word.length > 0);
}

type SentRecord = {
  readonly chat: ChatName;
  readonly words: readonly string[];
};

const actions = [
  "type",
  "type",
  "send",
  "send",
  "send",
  "enter-while-busy",
  "ask",
  "fail",
  "fail",
  "succeed",
  "open-gardens",
  "open-rivers",
  "open-new-chat",
] as const;

type Action = (typeof actions)[number];

function runOrder(seed: number, length: number) {
  const harness = createHarness("gardens");
  const story = [`Order ${String(seed)}`];
  const why = () => `${story.join(", ")}. ${rerun}`;
  const written = new Set<string>();
  const wordSent = new Map<string, SentRecord>();
  let failures = 0;
  let busyRefusals = 0;

  function checkBox() {
    const text = harness.box();
    const words = wordsIn(text);
    const open = harness.chat();
    const owned = words.flatMap((word) => {
      const record = wordSent.get(word);
      return record === undefined ? [] : [record];
    });
    for (const record of owned) {
      expect(open, why()).toBe(record.chat);
      expect(
        record.words.filter((word) => !words.includes(word)),
        why(),
      ).toEqual([]);
    }
    return { text, words, open };
  }

  function recordSent(chat: ChatName, words: readonly string[]) {
    const entry: SentRecord = { chat, words };
    for (const word of words) wordSent.set(word, entry);
  }

  function doSend() {
    const before = checkBox();
    const started = harness.pressEnter();
    if (started === "busy") {
      busyRefusals += 1;
      expect(harness.box(), why()).toBe(before.text);
      return;
    }
    if (started === "started") {
      recordSent(before.open, before.words);
    }
  }

  function doAsk(word: string) {
    const open = harness.chat();
    const started = harness.tapIdea(word);
    if (started === "busy") {
      busyRefusals += 1;
      return;
    }
    written.add(word);
    recordSent(open, [word]);
  }

  function doSettle(outcome: "sent" | "failed") {
    const settled = harness.settle(outcome);
    if (!settled) return;
    if (outcome === "failed") failures += 1;
    const latest = harness.attempts.at(-1);
    if (latest === undefined) return;
    const words = wordsIn(latest.text);
    const origin = wordSent.get(words[0] ?? "");
    if (origin === undefined) {
      throw new Error(`Unexpected attempt without origin: ${why()}`);
    }
    expect({ chat: latest.chat, words }, why()).toEqual({
      chat: origin.chat,
      words: [...origin.words],
    });
  }

  const roll = dice(seed);
  const stepHandlers: Record<Action, (turn: string) => void> = {
    type: (turn) => {
      const word = `word${turn}`;
      written.add(word);
      harness.appendWord(word);
    },
    send: doSend,
    "enter-while-busy": () => {
      if (harness.busy()) {
        doSend();
      } else {
        const before = harness.box();
        harness.pressEnterRaceBusy();
        if (before.trim().length > 0) busyRefusals += 1;
        expect(harness.box(), why()).toBe(before);
      }
    },
    ask: (turn) => doAsk(`idea${turn}`),
    fail: () => doSettle("failed"),
    succeed: () => doSettle("sent"),
    "open-gardens": () => harness.openChat("gardens"),
    "open-rivers": () => harness.openChat("rivers"),
    "open-new-chat": () => harness.openChat("new-chat"),
  };

  for (let turn = 0; turn < length; turn += 1) {
    const action = actions[roll(actions.length)] ?? "send";
    story.push(action);
    stepHandlers[action](String(turn));
    checkBox();
  }

  if (harness.busy()) doSettle("sent");
  for (const chat of [harness.chat(), ...allChats, ...allChats]) {
    harness.openChat(chat);
    for (let box = checkBox(); box.words.length > 0; box = checkBox()) {
      doSend();
      expect(harness.busy(), why()).toBe(true);
      doSettle("sent");
    }
  }

  const arrived = harness.attempts.filter(
    (attempt) => attempt.outcome === "sent",
  );
  const arrivedWords = arrived.flatMap((attempt) => wordsIn(attempt.text));
  expect(arrivedWords.toSorted(), why()).toEqual([...written].toSorted());

  return { failures, busyRefusals, promoted: harness.promoted() };
}

const seeds = Array.from({ length: 240 }, (_, index) => index + 1);

describe("generated orders of typing, sending, failing, busy refusals and switching", () => {
  test("every word typed arrives once and whole in the chat it was sent from", () => {
    let failures = 0;
    let busyRefusals = 0;
    let promoted = 0;
    for (const seed of seeds) {
      const result = runOrder(seed * 7919, 45);
      failures += result.failures;
      busyRefusals += result.busyRefusals;
      if (result.promoted) promoted += 1;
    }
    expect(failures, rerun).toBeGreaterThan(seeds.length);
    expect(busyRefusals, rerun).toBeGreaterThan(seeds.length);
    expect(promoted, rerun).toBeGreaterThan(50);
  });
});
