import { setTimeout as delay } from "node:timers/promises";
import { mkdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isRecord } from "./book-card";
import {
  readerMessage,
  transcriptMessages,
  transcriptStep,
} from "./agent-transcript";
import type { ChatMessage } from "./chat-thread";
import { saveLibrarianFile } from "./reader-state.server";
import type { Reader } from "./reader-assertion";
import { booksWebState } from "./state-folder.server";

type AgentState = "starting" | "idle" | "working" | "blocked" | "ended";

type ChatSummary = {
  readonly session: string;
  readonly title: string;
  readonly changedAt: number;
};

type AgentChat = {
  readonly state: AgentState;
  readonly waitingFor: string | null;
  readonly step: string | null;
  readonly messages: readonly ChatMessage[];
};

const streamMilliseconds = 500;
const streamLimitMilliseconds = 5 * 60_000;

const sessionPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function stateFolder(reader: Reader): string {
  return join(booksWebState(), "chats", reader.id);
}

function agentFolder(): string {
  return process.env.BOOKS_WEB_AGENT_DIR ?? join(process.cwd(), "agent");
}

function envFile(): string {
  const file = process.env.BOOKS_WEB_ENV_FILE?.trim() ?? "";
  if (file.length === 0) {
    throw new Error("BOOKS_WEB_ENV_FILE is not set for the books-web server");
  }
  return file;
}

function terminalName(reader: Reader, sessionId: string): string {
  if (!sessionPattern.test(sessionId)) throw new Error("Unknown chat");
  return `books-${reader.id}-${sessionId.slice(0, 8)}`;
}

function installedCommand(name: string): string {
  const found = Bun.which(name, { PATH: process.env.PATH ?? "" });
  if (found === null) {
    throw new Error(
      `${name} is not on PATH: install herdr-core (hc) and Claude Code (claude) on the machine that runs books-web`,
    );
  }
  return found;
}

function claudeAccountArgs(): readonly string[] {
  const folder = process.env.CLAUDE_CONFIG_DIR?.trim() ?? "";
  return folder.length === 0 ? [] : [`--claude-config-dir=${folder}`];
}

async function hc(args: readonly string[]) {
  const run = Bun.spawn([installedCommand("hc"), ...args], {
    env: process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ]);
  return { stdout, stderr, code };
}

async function launchAgent(
  reader: Reader,
  sessionId: string,
  sessionFlag: "--session-id" | "--resume",
): Promise<void> {
  const agent = agentFolder();
  const folder = stateFolder(reader);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const librarian = await saveLibrarianFile(
    reader,
    join(agent, "librarian.md"),
  );
  const started = await hc([
    "run",
    "--bg",
    "--no-parent",
    "--outlive-parent",
    "--name",
    terminalName(reader, sessionId),
    "--cwd",
    folder,
    "--label",
    "app=books-web",
    "bun",
    `--env-file=${envFile()}`,
    join(agent, "launch.ts"),
    ...claudeAccountArgs(),
    sessionFlag,
    sessionId,
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    join(agent, "mcp.json"),
    "--settings",
    join(agent, "settings.json"),
    "--setting-sources",
    "",
    "--permission-mode",
    "dontAsk",
    "--disable-slash-commands",
    "--system-prompt-file",
    librarian,
  ]);
  if (started.code !== 0) {
    throw new Error(`Could not start the librarian: ${started.stderr.trim()}`);
  }
}

export async function startAgentChat(reader: Reader): Promise<string> {
  const sessionId = crypto.randomUUID();
  await launchAgent(reader, sessionId, "--session-id");
  return sessionId;
}

async function agentStatus(
  reader: Reader,
  sessionId: string,
): Promise<{ readonly state: AgentState; readonly waitingFor: string | null }> {
  const got = await hc(["get", terminalName(reader, sessionId), "--json"]);
  if (got.code !== 0) return { state: "ended", waitingFor: null };
  let record: unknown;
  try {
    record = JSON.parse(got.stdout);
  } catch {
    return { state: "ended", waitingFor: null };
  }
  if (!isRecord(record) || record.state !== "live") {
    return { state: "ended", waitingFor: null };
  }
  const status = isRecord(record.status) ? record.status : {};
  const state = status.state;
  if (state === "blocked") {
    const waitingFor =
      typeof status.msg === "string" ? status.msg : "an answer";
    return { state: "blocked", waitingFor };
  }
  if (state === "working") return { state, waitingFor: null };
  if (state === "idle" || state === "done") {
    return { state: "idle", waitingFor: null };
  }
  return { state: "starting", waitingFor: null };
}

function projectsFolder(): string {
  return join(
    process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"),
    "projects",
  );
}

function chatLogFolder(reader: Reader): string {
  return join(
    projectsFolder(),
    stateFolder(reader).replace(/[^A-Za-z0-9]/g, "-"),
  );
}

async function transcriptFile(
  reader: Reader,
  sessionId: string,
): Promise<string | null> {
  if (!sessionPattern.test(sessionId)) throw new Error("Unknown chat");
  const file = join(chatLogFolder(reader), `${sessionId}.jsonl`);
  return (await Bun.file(file).exists()) ? file : null;
}

export async function readAgentChat(
  reader: Reader,
  sessionId: string,
): Promise<AgentChat> {
  const status = await agentStatus(reader, sessionId);
  const file = await transcriptFile(reader, sessionId);
  const transcript = file ? await Bun.file(file).text() : "";
  return {
    ...status,
    step: transcriptStep(transcript),
    messages: transcriptMessages(transcript),
  };
}

export async function* streamAgentChat(
  reader: Reader,
  sessionId: string,
  signal?: AbortSignal,
): AsyncGenerator<AgentChat> {
  const until = Date.now() + streamLimitMilliseconds;
  let last = "";
  while (signal?.aborted !== true && Date.now() < until) {
    const chat = await readAgentChat(reader, sessionId);
    const seen = JSON.stringify(chat);
    if (seen !== last) {
      last = seen;
      yield chat;
    }
    try {
      await delay(streamMilliseconds, undefined, { signal });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ABORT_ERR"
      ) {
        return;
      }
      throw error;
    }
  }
}

export async function readAgentChats(
  reader: Reader,
): Promise<readonly ChatSummary[]> {
  const folder = chatLogFolder(reader);
  const chats: ChatSummary[] = [];
  try {
    for await (const found of new Bun.Glob("*.jsonl").scan(folder)) {
      const session = found.slice(0, -".jsonl".length);
      if (!sessionPattern.test(session)) continue;
      const file = join(folder, found);
      const asked = transcriptMessages(await Bun.file(file).text()).find(
        (message) => message.kind === "asked",
      );
      if (asked === undefined) continue;
      const changedAt = (await stat(file)).mtimeMs;
      chats.push({ session, title: asked.text.slice(0, 60), changedAt });
    }
  } catch {
    return [];
  }
  return chats.sort((a, b) => b.changedAt - a.changedAt);
}

export async function sendToAgentChat(
  reader: Reader,
  sessionId: string,
  text: string,
): Promise<void> {
  const name = terminalName(reader, sessionId);
  let resumed = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const status = await agentStatus(reader, sessionId);
    if (status.state === "ended") {
      if (resumed) throw new Error("The librarian could not reopen this chat");
      await hc(["kill", name]);
      await launchAgent(reader, sessionId, "--resume");
      resumed = true;
    }
    if (status.state === "blocked") {
      throw new Error(
        `The librarian is waiting for Nathan (${status.waitingFor ?? "an answer"})`,
      );
    }
    if (status.state === "idle") {
      const sent = await hc(["send", name, readerMessage(text)]);
      if (sent.code === 0) return;
    }
    await delay(1000);
  }
  throw new Error("The librarian did not get ready in time");
}
