import { describe, expect, test } from "bun:test";
import {
  QueryClient,
  QueryObserver,
  focusManager,
} from "@tanstack/react-query";
import { emptyCard } from "../src/reader-card";
import type { ReaderPage } from "../src/reader-state.server";
import {
  type BookPage,
  type OpenChat,
  type ServerReads,
  serverState,
} from "../src/server-state";

const session = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";

function openChat(said: string): OpenChat {
  return {
    session,
    chat: {
      state: "idle",
      waitingFor: null,
      step: null,
      messages: [
        { kind: "asked", id: "asked", text: "Gentle books about gardens" },
        { kind: "said", id: "said", text: said },
      ],
    },
    enrichment: [],
  };
}

const enriched = "0a".repeat(16);
const late = "0b".repeat(16);

function bookPage(md5: string): BookPage {
  return {
    book: {
      id: `md5:${md5}`,
      md5,
      title: "The Garden Year",
      author: "Ada Fern",
      year: "2001",
      format: "epub",
      sizeBytes: 300_000,
      languages: ["en"],
    },
    enrichment:
      md5 === enriched ? { description: "A quiet year.", rating: null } : null,
  };
}

const readerPage: ReaderPage = {
  name: "Frame",
  card: emptyCard,
  notes: "",
  shelf: [],
  note: null,
  once: { firstQuestions: "answered", noteSeen: true },
};

function world(
  saved: readonly { readonly session: string; readonly title: string }[] = [],
) {
  const calls: string[] = [];
  const reads: ServerReads = {
    chats: async () => {
      calls.push("chats");
      return saved;
    },
    openChat: async (wanted) => {
      calls.push(`chat ${wanted}`);
      return wanted === session ? openChat("I found four.") : null;
    },
    readerPage: async () => {
      calls.push("reader page");
      return readerPage;
    },
    bookPage: async (md5) => {
      calls.push(`book page ${md5}`);
      return bookPage(md5);
    },
  };
  const client = new QueryClient();
  return { calls, client, state: serverState(reads) };
}

function idle(client: QueryClient): Promise<void> {
  return new Promise((settle) => {
    if (client.isFetching() === 0) {
      settle();
      return;
    }
    const stop = client.getQueryCache().subscribe(() => {
      if (client.isFetching() > 0) return;
      stop();
      settle();
    });
  });
}

describe("server state in memory", () => {
  test("a chat read once is answered from memory the second time", async () => {
    const { calls, client, state } = world();
    const first = await client.query(state.chat(session));
    const second = await client.query(state.chat(session));
    expect(second).toBe(first);
    expect(calls).toEqual([`chat ${session}`]);
  });

  test("a book page with its enrichment is answered from memory the second time", async () => {
    const { calls, client, state } = world();
    const first = await client.query(state.bookPage(enriched));
    const second = await client.query(state.bookPage(enriched));
    expect(second).toBe(first);
    expect(calls).toEqual([`book page ${enriched}`]);
  });

  test("a book page whose enrichment came too late is read again", async () => {
    const { calls, client, state } = world();
    await client.query(state.bookPage(late));
    await client.query(state.bookPage(late));
    expect(calls).toEqual([`book page ${late}`, `book page ${late}`]);
  });

  test("an unknown chat reads as nothing", async () => {
    const { calls, client, state } = world();
    expect(await client.query(state.chat(other))).toBeNull();
    expect(calls).toEqual([`chat ${other}`]);
  });

  test("a started chat is in memory before any server read", async () => {
    const saved = [{ session: other, title: "Books about rivers" }];
    const { calls, client, state } = world(saved);
    await client.query(state.chats);
    state.started(client, session, "Gentle books about gardens");
    expect(await client.query(state.chat(session))).toEqual({
      session,
      chat: { state: "starting", waitingFor: null, step: null, messages: [] },
      enrichment: [],
    });
    expect(await client.query(state.chats)).toEqual([
      { session, title: "Gentle books about gardens" },
      ...saved,
    ]);
    expect(calls).toEqual(["chats"]);
  });

  test("a started chat leaves an unread chat list to the server", async () => {
    const saved = [{ session: other, title: "Books about rivers" }];
    const { calls, client, state } = world(saved);
    state.started(client, session, "Gentle books about gardens");
    expect(await client.query(state.chats)).toEqual(saved);
    expect(calls).toEqual(["chats"]);
  });

  test("a streamed chat replaces the one in memory and leaves the old one whole", async () => {
    const { client, state } = world([
      { session, title: "Chat" },
      { session: other, title: "Books about rivers" },
    ]);
    await client.query(state.chats);
    const before = await client.query(state.chat(session));
    const kept = structuredClone(before);
    const streamed = openChat("Here are two more.").chat;
    state.streamed(client, session, { ...streamed, state: "working" });
    expect(await client.query(state.chat(session))).toEqual({
      ...openChat("Here are two more."),
      chat: { ...streamed, state: "working" },
    });
    expect(before).toEqual(kept);
    expect(await client.query(state.chats)).toEqual([
      { session, title: "Gentle books about gardens" },
      { session: other, title: "Books about rivers" },
    ]);
  });

  test("a streamed chat with no messages yet keeps the messages in memory", async () => {
    const { client, state } = world();
    const before = await client.query(state.chat(session));
    state.streamed(client, session, {
      state: "working",
      waitingFor: "a reply",
      step: "searching",
      messages: [],
    });
    expect(await client.query(state.chat(session))).toEqual({
      ...openChat("I found four."),
      chat: {
        state: "working",
        waitingFor: "a reply",
        step: "searching",
        messages: before?.chat.messages ?? [],
      },
    });
  });

  test("a streamed chat that is not in memory stays out of it", async () => {
    const { client, state } = world();
    state.streamed(client, other, openChat("Lost.").chat);
    expect(client.getQueryData(state.chat(other).queryKey)).toBeUndefined();
  });

  test("a sent message marks the chat in memory as working before the message shows", async () => {
    const { client, state } = world();
    await client.query(state.chat(session));
    state.sent(client, session, 1);
    state.sent(client, other, 0);
    expect(await client.query(state.chat(session))).toEqual({
      ...openChat("I found four."),
      chat: { ...openChat("I found four.").chat, state: "working" },
    });
    expect(client.getQueryData(state.chat(other).queryKey)).toBeUndefined();
  });

  test("a send that resolves while the reply runs keeps the streamed working state", async () => {
    const { client, state } = world();
    await client.query(state.chat(session));
    const running = {
      state: "working" as const,
      waitingFor: null,
      step: "Searching",
      messages: [
        ...openChat("I found four.").chat.messages,
        { kind: "asked" as const, id: "asked-2", text: "More about owls" },
      ],
    };
    state.streamed(client, session, running);
    state.sent(client, session, 1);
    expect((await client.query(state.chat(session)))?.chat).toEqual(running);
  });

  test("a send that resolves after the reply ended leaves the chat idle", async () => {
    const { client, state } = world();
    await client.query(state.chat(session));
    const finished = {
      state: "idle" as const,
      waitingFor: null,
      step: null,
      messages: [
        ...openChat("I found four.").chat.messages,
        { kind: "asked" as const, id: "asked-2", text: "More about owls" },
        { kind: "said" as const, id: "said-2", text: "Here are two on owls." },
      ],
    };
    state.streamed(client, session, finished);
    state.sent(client, session, 1);
    expect((await client.query(state.chat(session)))?.chat).toEqual(finished);
  });

  test("sent only marks working when the sent message has not arrived across every initial count, state and arrival offset", async () => {
    const states = ["starting", "working", "idle"] as const;
    for (const after of [0, 1, 2, 5]) {
      for (const current of states) {
        for (const arrived of [0, 1, 2]) {
          const { client, state } = world();
          state.started(client, session, "Topic");
          const messages = Array.from(
            { length: after + arrived },
            (_, index) => ({
              kind: "asked" as const,
              id: `asked-${String(index)}`,
              text: `Question ${String(index)}`,
            }),
          );
          state.streamed(client, session, {
            state: current,
            waitingFor: null,
            step: null,
            messages,
          });
          state.sent(client, session, after);
          const got = await client.query(state.chat(session));
          expect(got?.chat.state).toBe(arrived === 0 ? "working" : current);
        }
      }
    }
  });

  test("a saved reader card page is answered from memory", async () => {
    const { calls, client, state } = world();
    await client.query(state.readerPage);
    const saved: ReaderPage = { ...readerPage, notes: "Likes rivers" };
    state.readerPageSaved(client, saved);
    expect(await client.query(state.readerPage)).toEqual(saved);
    expect(calls).toEqual(["reader page"]);
  });

  test("regaining focus reads the chat list again, never an open chat or the reader page", async () => {
    const { calls, client, state } = world();
    await client.query(state.chats);
    await client.query(state.chat(session));
    await client.query(state.readerPage);
    client.mount();
    const watching = [
      new QueryObserver(client, state.chats).subscribe(() => {}),
      new QueryObserver(client, state.chat(session)).subscribe(() => {}),
      new QueryObserver(client, state.readerPage).subscribe(() => {}),
    ];
    await idle(client);
    calls.length = 0;
    const readAgain = new Promise<void>((settle) => {
      const stop = client.getQueryCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "success") {
          stop();
          settle();
        }
      });
    });
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await readAgain;
    await idle(client);
    for (const stop of watching) stop();
    client.unmount();
    focusManager.setFocused(undefined);
    expect(calls).toEqual(["chats"]);
  });

  test("a read nobody waits for any more is cancelled on the server too", async () => {
    const heard: AbortSignal[] = [];
    const listening = (signal: AbortSignal) => {
      heard.push(signal);
      return new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => {
          reject(signal.reason);
        });
      });
    };
    const state = serverState({
      chats: listening,
      openChat: (_, signal) => listening(signal),
      readerPage: listening,
      bookPage: (_, signal) => listening(signal),
    });
    const client = new QueryClient();
    const reads = [
      client.fetchQuery(state.chats).catch(() => null),
      client.fetchQuery(state.chat(session)).catch(() => null),
      client.fetchQuery(state.readerPage).catch(() => null),
      client.fetchQuery(state.bookPage(enriched)).catch(() => null),
    ];
    await client.cancelQueries();
    await Promise.all(reads);
    expect(heard.map((signal) => signal.aborted)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
