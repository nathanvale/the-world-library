import { homedir } from "node:os";
import { mkdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { isRecord } from "./book-card";
import { readerMessage, transcriptMessages } from "./agent-transcript";
import type { ChatMessage } from "./chat-thread";

type AgentState = "starting" | "idle" | "working" | "blocked" | "ended";

type AgentChat = {
  readonly state: AgentState;
  readonly waitingFor: string | null;
  readonly messages: readonly ChatMessage[];
};

const sessionPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function stateFolder(): string {
  const xdgState = process.env.XDG_STATE_HOME ?? "";
  const stateHome = isAbsolute(xdgState)
    ? xdgState
    : join(homedir(), ".local/state");
  return join(stateHome, "nathanvale.com/books-web/chats");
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

function terminalName(sessionId: string): string {
  if (!sessionPattern.test(sessionId)) throw new Error("Unknown chat");
  return `books-${sessionId.slice(0, 8)}`;
}

function installedCommand(name: string): string {
  const found = Bun.which(name);
  if (found === null) {
    throw new Error(
      `${name} is not on PATH: install herdr-core (hc) and Claude Code (claude) on the machine that runs books-web`,
    );
  }
  return found;
}

async function hc(args: readonly string[]) {
  const run = Bun.spawn([installedCommand("hc"), ...args], {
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

export async function startAgentChat(): Promise<string> {
  const sessionId = crypto.randomUUID();
  const agent = agentFolder();
  await mkdir(stateFolder(), { recursive: true, mode: 0o700 });
  const started = await hc([
    "run",
    "--bg",
    "--no-parent",
    "--outlive-parent",
    "--name",
    terminalName(sessionId),
    "--cwd",
    stateFolder(),
    "--label",
    "app=books-web",
    "bun",
    `--env-file=${envFile()}`,
    join(agent, "launch.ts"),
    "--session-id",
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
    join(agent, "librarian.md"),
  ]);
  if (started.code !== 0) {
    throw new Error(`Could not start the librarian: ${started.stderr.trim()}`);
  }
  return sessionId;
}

async function agentStatus(
  sessionId: string,
): Promise<{ readonly state: AgentState; readonly waitingFor: string | null }> {
  const got = await hc(["get", terminalName(sessionId), "--json"]);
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

async function transcriptFile(sessionId: string): Promise<string | null> {
  const projects = join(
    process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"),
    "projects",
  );
  for await (const found of new Bun.Glob(`*/${sessionId}.jsonl`).scan(
    projects,
  )) {
    return join(projects, found);
  }
  return null;
}

export async function readAgentChat(sessionId: string): Promise<AgentChat> {
  const status = await agentStatus(sessionId);
  const file = await transcriptFile(sessionId);
  const messages = file ? transcriptMessages(await Bun.file(file).text()) : [];
  return { ...status, messages };
}

export async function sendToAgentChat(
  sessionId: string,
  text: string,
): Promise<void> {
  const name = terminalName(sessionId);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const status = await agentStatus(sessionId);
    if (status.state === "ended") throw new Error("This chat has ended");
    if (status.state === "blocked") {
      throw new Error(
        `The librarian is waiting for Nathan (${status.waitingFor ?? "an answer"})`,
      );
    }
    if (status.state === "idle") {
      const sent = await hc(["send", name, readerMessage(text)]);
      if (sent.code === 0) return;
    }
    await Bun.sleep(1000);
  }
  throw new Error("The librarian did not get ready in time");
}
