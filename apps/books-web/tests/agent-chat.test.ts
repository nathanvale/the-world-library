import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import { testFolder } from "./support/test-folder";
import {
  readAgentChat,
  readAgentChats,
  streamAgentChat,
} from "../src/agent-chat.server";

const older = "11111111-1111-4111-8111-111111111111";
const newer = "22222222-2222-4222-8222-222222222222";
const silent = "33333333-3333-4333-8333-333333333333";
const hers = "44444444-4444-4444-8444-444444444444";
const melanie = { id: "melanie", name: "Melanie", email: "m@example.com" };
const nathan = { id: "nathan", name: "Nathan", email: "n@example.com" };

function logFolder(readerId: string): string {
  const stateFolder = join(
    home,
    "state/nathanvale.com/books-web/chats",
    readerId,
  );
  return join(
    home,
    "claude/projects",
    stateFolder.replace(/[^A-Za-z0-9]/g, "-"),
  );
}

function asked(text: string): string {
  return JSON.stringify({
    type: "user",
    uuid: `u-${text}`,
    message: { role: "user", content: `Reader: ${text}` },
  });
}

let home = "";

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
const kept = {
  state: process.env.XDG_STATE_HOME,
  claude: process.env.CLAUDE_CONFIG_DIR,
  path: process.env.PATH,
};

async function withoutLibrarian(): Promise<void> {
  const bin = join(home, "bin");
  await Bun.write(join(bin, "hc"), "#!/bin/sh\nexit 1\n");
  await chmod(join(bin, "hc"), 0o755);
  process.env.PATH = `${bin}:${kept.path ?? ""}`;
}

beforeAll(async () => {
  home = testFolder("books-web-chats-");
  process.env.XDG_STATE_HOME = join(home, "state");
  process.env.CLAUDE_CONFIG_DIR = join(home, "claude");
  await withoutLibrarian();
  const logs = logFolder("nathan");
  await mkdir(logs, { recursive: true });
  await mkdir(logFolder("melanie"), { recursive: true });
  await Bun.write(
    join(logFolder("melanie"), `${hers}.jsonl`),
    asked("nigella lawson christmas"),
  );
  await Bun.write(join(logs, `${older}.jsonl`), asked("books on hypnosis"));
  await Bun.write(join(logs, `${newer}.jsonl`), asked("Rhythms of the Brain"));
  await Bun.write(join(logs, `${silent}.jsonl`), "");
  await Bun.write(join(logs, "not-a-chat.jsonl"), asked("ignored"));
  await utimes(join(logs, `${older}.jsonl`), 1_000, 1_000);
  await utimes(join(logs, `${newer}.jsonl`), 2_000, 2_000);
});

afterAll(async () => {
  restore("XDG_STATE_HOME", kept.state);
  restore("CLAUDE_CONFIG_DIR", kept.claude);
  restore("PATH", kept.path);
  await rm(home, { recursive: true, force: true });
});

describe("saved chats", () => {
  test("lists chats with a reader message, newest first, titled by the first message", async () => {
    const chats = await readAgentChats(nathan);
    expect(chats.map((chat) => [chat.session, chat.title])).toEqual([
      [newer, "Rhythms of the Brain"],
      [older, "books on hypnosis"],
    ]);
  });

  test("a chat stream ends as soon as its reader leaves, without waiting out its pause", async () => {
    const leaving = new AbortController();
    const chats = streamAgentChat(nathan, newer, leaving.signal);
    const first = await chats.next();
    expect(first.done, "bun test tests/agent-chat.test.ts").toBe(false);
    const ended = chats.next();
    const started = performance.now();
    leaving.abort();
    expect(await ended, "bun test tests/agent-chat.test.ts").toEqual({
      done: true,
      value: undefined,
    });
    expect(
      performance.now() - started,
      "the stream waited out its pause after the reader left",
    ).toBeLessThan(250);
  });

  test("each reader lists only their own chats", async () => {
    const mine = await readAgentChats(melanie);
    expect(mine.map((chat) => chat.title)).toEqual([
      "nigella lawson christmas",
    ]);
  });

  test("a reader cannot read another reader's chat by its session", async () => {
    const theirs = await readAgentChat(melanie, newer);
    const own = await readAgentChat(nathan, newer);
    expect([theirs.messages.length, own.messages.length]).toEqual([0, 1]);
  });
});

describe("the Librarian's settings", () => {
  test("pin the Librarian to Sonnet 5.5 at medium effort, whichever account launches it", async () => {
    const settings: unknown = await Bun.file(
      join(import.meta.dir, "../agent/settings.json"),
    ).json();
    expect(settings).toMatchObject({
      model: "claude-sonnet-5-5",
      effortLevel: "medium",
    });
  });
});
