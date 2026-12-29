import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createChatState, newChatId } from "../src/chat-state";

const rerun = "rerun: bun test apps/books-web/tests/chat-state.test.ts";
const routerModule = fileURLToPath(
  new URL("../src/router.tsx", import.meta.url),
);

const routerIsolationScript = `
import { getRouter } from ${JSON.stringify(routerModule)};
const first = getRouter();
const second = getRouter();
const firstState = first.options.context.chatState;
const secondState = second.options.context.chatState;
firstState.messages.write("a gentle book about lighthouses");
const taken = firstState.messages.takeWritten();
if (taken !== null) firstState.messages.ended(taken, "failed");
firstState.beginSend();
firstState.markFailed({
  chatId: "session-gardens",
  session: "session-gardens",
  error: "offline",
});
firstState.promote({
  chatId: "chat-0",
  session: "session-first",
  sending: { id: "msg-1", text: "a gentle book about lighthouses", after: 0 },
});
console.log(JSON.stringify({
  sameOwner: firstState === secondState,
  firstBox: firstState.messages.read(),
  secondBox: secondState.messages.read(),
  secondBusy: secondState.read().busy,
  secondNotes: secondState.read().notes,
  secondShownId: secondState.read().shown.id,
  secondShownSession: secondState.read().shown.session,
  secondStartedAs: secondState.startedAs("session-first") ?? null,
}));
`;

describe("chat state", () => {
  test("two routers share no unsent messages, notes, new chats or busy state", () => {
    const run = Bun.spawnSync([process.execPath, "-e", routerIsolationScript], {
      env: { ...process.env },
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10_000,
    });
    expect(run.exitedDueToTimeout, rerun).toBe(false);
    expect(run.signalCode, rerun).toBeUndefined();
    expect(run.exitCode, `${run.stderr.toString()} ${rerun}`).toBe(0);
    const result: unknown = JSON.parse(run.stdout.toString());
    expect(result, rerun).toEqual({
      sameOwner: false,
      firstBox: "a gentle book about lighthouses",
      secondBox: "",
      secondBusy: false,
      secondNotes: {},
      secondShownId: newChatId,
      secondShownSession: null,
      secondStartedAs: null,
    });
  });

  test("leaving / after a new chat gains its address yields a fresh empty chat while keeping startedAs", () => {
    const state = createChatState();
    const before = state.read();
    expect(state.read(), rerun).toBe(before);

    state.enterIndex();
    state.promote({
      chatId: newChatId,
      session: "session-new",
      sending: {
        id: "msg-1",
        text: "books about islands",
        after: 0,
      },
    });
    expect(state.read().shown.id, rerun).toBe(newChatId);
    expect(state.read().shown.session, rerun).toBe("session-new");
    expect(state.startedAs("session-new"), rerun).toBe(newChatId);

    state.leaveIndex();
    expect(state.read().shown.id, rerun).not.toBe(newChatId);
    expect(state.read().shown.session, rerun).toBeNull();
    expect(state.startedAs("session-new"), rerun).toBe(newChatId);

    const stable = state.read();
    state.enterIndex();
    expect(state.read(), rerun).toBe(stable);
  });

  test("promoting a new chat after leaving / immediately advances to a fresh empty chat", () => {
    const state = createChatState();
    state.enterIndex();
    state.leaveIndex();
    state.promote({
      chatId: newChatId,
      session: "session-away",
      sending: {
        id: "msg-1",
        text: "books about clouds",
        after: 0,
      },
    });
    expect(state.read().shown.id, rerun).not.toBe(newChatId);
    expect(state.read().shown.session, rerun).toBeNull();
    expect(state.startedAs("session-away"), rerun).toBe(newChatId);
  });
});
