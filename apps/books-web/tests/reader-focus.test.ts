import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Chat, ChatMessage } from "../src/chat-thread";

const rerun = "rerun: bun test apps/books-web/tests/reader-focus.test.ts";

const announceAfter = 400;

function chatWith(
  messages: readonly ChatMessage[],
  state: string,
  step: string | null,
): Chat {
  return {
    id: "chat-1",
    session: "session-1",
    state,
    waitingFor: null,
    step,
    title: "Gardens",
    messages,
    sending: null,
    failure: null,
  };
}

const asked: ChatMessage = { kind: "asked", id: "asked-1", text: "Gardens" };

function said(text: string): ChatMessage {
  return { kind: "said", id: "said-1", text };
}

async function announcementsFor(
  chats: readonly { readonly chat: Chat; readonly working: boolean }[],
): Promise<string[]> {
  const { startView } = await import("./support/view-world");
  const { useAnnouncement } = await import("../src/reader-focus");
  const { createElement, useLayoutEffect } = await import("react");
  const spoken: string[] = [];
  function Status(props: { readonly chat: Chat; readonly working: boolean }) {
    const words = useAnnouncement(props.chat, props.working, null);
    useLayoutEffect(() => {
      if (words.length > 0 && spoken.at(-1) !== words) spoken.push(words);
    });
    return null;
  }
  const view = startView();
  for (const each of chats) {
    await view.show(createElement(Status, each));
    await view.act(() => {
      jest.advanceTimersByTime(announceAfter / 4);
    });
  }
  await view.act(() => {
    jest.advanceTimersByTime(announceAfter * 2);
  });
  await view.stop();
  return spoken;
}

describe("chat status", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test(`the librarian's steps stay quiet and the finished reply is said once (${rerun})`, async () => {
    const spoken = await announcementsFor([
      { chat: chatWith([asked], "idle", null), working: false },
      { chat: chatWith([asked], "working", null), working: true },
      { chat: chatWith([asked], "working", "Searching"), working: true },
      { chat: chatWith([asked], "working", "Reading"), working: true },
      {
        chat: chatWith([asked, said("I found")], "working", "Reading"),
        working: true,
      },
      {
        chat: chatWith([asked, said("I found four books.")], "idle", null),
        working: false,
      },
    ]);
    expect(spoken).toEqual(["I found four books."]);
  });

  test(`opening a chat says nothing until something new arrives (${rerun})`, async () => {
    const spoken = await announcementsFor([
      { chat: chatWith([], "idle", null), working: false },
      { chat: chatWith([asked, said("Hello.")], "idle", null), working: false },
    ]);
    expect(spoken).toEqual([]);
  });

  test(`a failed send is said (${rerun})`, async () => {
    const problem: ChatMessage = {
      kind: "problem",
      id: "problem-1",
      text: "Error: The librarian is offline.",
    };
    const spoken = await announcementsFor([
      { chat: chatWith([asked], "idle", null), working: false },
      { chat: chatWith([asked], "idle", null), working: true },
      { chat: chatWith([asked, problem], "idle", null), working: false },
    ]);
    expect(spoken).toEqual(["The librarian is offline."]);
  });
});
