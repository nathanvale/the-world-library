import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import { testFolder } from "./support/test-folder";
import { readAgentChats } from "../src/agent-chat.server";

const older = "11111111-1111-4111-8111-111111111111";
const newer = "22222222-2222-4222-8222-222222222222";
const silent = "33333333-3333-4333-8333-333333333333";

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
};

beforeAll(async () => {
  home = testFolder("books-web-chats-");
  process.env.XDG_STATE_HOME = join(home, "state");
  process.env.CLAUDE_CONFIG_DIR = join(home, "claude");
  const stateFolder = join(home, "state/nathanvale.com/books-web/chats");
  const logs = join(
    home,
    "claude/projects",
    stateFolder.replace(/[^A-Za-z0-9]/g, "-"),
  );
  await mkdir(logs, { recursive: true });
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
  await rm(home, { recursive: true, force: true });
});

describe("saved chats", () => {
  test("lists chats with a reader message, newest first, titled by the first message", async () => {
    const chats = await readAgentChats();
    expect(chats.map((chat) => [chat.session, chat.title])).toEqual([
      [newer, "Rhythms of the Brain"],
      [older, "books on hypnosis"],
    ]);
  });
});
