import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

type Turn = readonly { readonly after: number; readonly line: string }[];

type Terminal = {
  readonly session: string;
  readonly sentAt: number | null;
  readonly written: number;
};

const folder = process.env.BOOKS_WEB_FRAMES_LIBRARIAN ?? "";
const transcripts = process.env.BOOKS_WEB_FRAMES_TRANSCRIPTS ?? "";
const [command = "", ...given] = process.argv.slice(2);

function after(flag: string): string | undefined {
  const at = given.indexOf(flag);
  return at === -1 ? undefined : given[at + 1];
}

function terminalFile(name: string): string {
  return join(folder, `${name}.json`);
}

function save(name: string, terminal: Terminal) {
  writeFileSync(terminalFile(name), JSON.stringify(terminal));
}

function transcriptOf(terminal: Terminal): string {
  mkdirSync(transcripts, { recursive: true });
  return join(transcripts, `${terminal.session}.jsonl`);
}

const startMilliseconds = 250;

function started(): number {
  Bun.sleepSync(startMilliseconds);
  const name = after("--name") ?? "";
  const session = after("--session-id") ?? after("--resume") ?? "";
  save(name, { session, sentAt: null, written: 0 });
  return 0;
}

function sent(name: string, terminal: Terminal): number {
  appendFileSync(
    transcriptOf(terminal),
    `${JSON.stringify({
      type: "user",
      uuid: `asked-${String(Date.now())}`,
      message: { role: "user", content: given[1] ?? "" },
    })}\n`,
  );
  save(name, { ...terminal, sentAt: Date.now(), written: 0 });
  return 0;
}

function status(name: string, terminal: Terminal): number {
  const turn = JSON.parse(
    readFileSync(join(folder, "turn.json"), "utf8"),
  ) as Turn;
  let written = terminal.written;
  if (terminal.sentAt !== null) {
    const elapsed = Date.now() - terminal.sentAt;
    for (const due of turn.slice(written)) {
      if (due.after > elapsed) break;
      appendFileSync(transcriptOf(terminal), `${due.line}\n`);
      written += 1;
    }
    save(name, { ...terminal, written });
  }
  const working = terminal.sentAt !== null && written < turn.length;
  process.stdout.write(
    JSON.stringify({
      state: "live",
      status: { state: working ? "working" : "idle" },
    }),
  );
  return 0;
}

function answered(): number {
  if (command === "run") return started();
  if (command === "kill") return 0;
  const name = given[0] ?? "";
  if (!existsSync(terminalFile(name))) return 1;
  const terminal = JSON.parse(
    readFileSync(terminalFile(name), "utf8"),
  ) as Terminal;
  if (command === "send") return sent(name, terminal);
  if (command === "get") return status(name, terminal);
  return 1;
}

export const librarianScript = import.meta.path;

if (import.meta.main) process.exit(answered());
