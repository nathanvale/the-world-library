import {
  type BookFilter,
  isRecord,
  parseBookFileLink,
  parseBookFilter,
  parseBookSearch,
} from "./book-card";
import type { ChatMessage } from "./chat-thread";

const readerPrefix = "Reader: ";

const searchTool = "mcp__books__search_catalog";
const downloadTool = "mcp__books__download_library_file";

function toolText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) =>
      isRecord(block) && typeof block.text === "string" ? block.text : "",
    )
    .join("");
}

function toolPayload(entry: Readonly<Record<string, unknown>>, block: unknown) {
  const meta = entry.mcpMeta;
  if (isRecord(meta) && isRecord(meta.structuredContent)) {
    return meta.structuredContent;
  }
  const text = isRecord(block) ? toolText(block.content) : "";
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

function blocksOf(entry: Readonly<Record<string, unknown>>): unknown[] {
  const message = entry.message;
  if (!isRecord(message)) return [];
  const { content } = message;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? content : [];
}

function readerText(entry: Readonly<Record<string, unknown>>): string | null {
  for (const block of blocksOf(entry)) {
    if (!isRecord(block) || block.type !== "text") continue;
    if (typeof block.text !== "string") continue;
    if (block.text.startsWith(readerPrefix)) {
      return block.text.slice(readerPrefix.length);
    }
  }
  return null;
}

type ToolCall = { readonly name: string; readonly filter: BookFilter };

function toolMessage(
  call: ToolCall,
  payload: unknown,
  id: string,
): ChatMessage | null {
  const { name } = call;
  try {
    if (name === searchTool) {
      const search = parseBookSearch(payload, call.filter);
      return { kind: "books", id, search };
    }
    if (name === downloadTool) {
      return { kind: "file", id, link: parseBookFileLink(payload) };
    }
  } catch {
    return null;
  }
  return null;
}

type TranscriptEntry = Readonly<Record<string, unknown>>;
type ToolNames = Map<string, ToolCall>;

function parseEntry(line: string): TranscriptEntry | null {
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(entry)) return null;
  if (entry.isSidechain === true || entry.isMeta === true) return null;
  return entry;
}

function readerMessages(
  entry: TranscriptEntry,
  id: string,
  toolNames: ToolNames,
): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const asked = readerText(entry);
  if (asked !== null) messages.push({ kind: "asked", id, text: asked });
  for (const block of blocksOf(entry)) {
    if (!isRecord(block) || block.type !== "tool_result") continue;
    const call = toolNames.get(String(block.tool_use_id));
    if (call === undefined) continue;
    const shown = toolMessage(call, toolPayload(entry, block), `${id}-tool`);
    if (shown !== null) messages.push(shown);
  }
  return messages;
}

function saidText(block: unknown): string {
  if (!isRecord(block) || block.type !== "text") return "";
  return typeof block.text === "string" ? block.text.trim() : "";
}

function librarianMessages(
  entry: TranscriptEntry,
  id: string,
  toolNames: ToolNames,
): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const [part, block] of blocksOf(entry).entries()) {
    if (
      isRecord(block) &&
      block.type === "tool_use" &&
      typeof block.name === "string"
    ) {
      toolNames.set(String(block.id), {
        name: block.name,
        filter: parseBookFilter(block.input),
      });
    }
    const text = saidText(block);
    if (text)
      messages.push({ kind: "said", id: `${id}-${String(part)}`, text });
  }
  return messages;
}

export function transcriptMessages(transcript: string): ChatMessage[] {
  const toolNames: ToolNames = new Map();
  const messages: ChatMessage[] = [];
  for (const [index, line] of transcript.split("\n").entries()) {
    const entry = parseEntry(line);
    if (entry === null) continue;
    const id =
      typeof entry.uuid === "string" ? entry.uuid : `line-${String(index)}`;
    if (entry.type === "user") {
      messages.push(...readerMessages(entry, id, toolNames));
    }
    if (entry.type === "assistant") {
      messages.push(...librarianMessages(entry, id, toolNames));
    }
  }
  return messages;
}

export function readerMessage(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim().slice(0, 1000);
  return `${readerPrefix}${oneLine}`;
}

const toolSteps: Readonly<Record<string, string>> = {
  mcp__books__get_catalog_record: "Checking a catalogue record.",
  mcp__books__download_library_file: "Fetching the book.",
};

function calledStep(block: Readonly<Record<string, unknown>>): string {
  const input = isRecord(block.input) ? block.input : {};
  if (block.name === searchTool && typeof input.query === "string") {
    return `Searching the catalogue for “${input.query}”.`;
  }
  return toolSteps[String(block.name)] ?? "Working on your request.";
}

function resultStep(payload: unknown): string {
  if (isRecord(payload) && typeof payload.total === "number") {
    return `Looking through ${payload.total.toLocaleString("en-AU")} matches.`;
  }
  return "Reading the results.";
}

function entryStep(entry: TranscriptEntry, step: string | null) {
  if (entry.type === "user" && readerText(entry) !== null) {
    return "Reading your request.";
  }
  let next = step;
  for (const block of blocksOf(entry)) {
    if (!isRecord(block)) continue;
    if (block.type === "tool_use") next = calledStep(block);
    if (block.type === "tool_result") {
      next = resultStep(toolPayload(entry, block));
    }
  }
  return next;
}

export function transcriptStep(transcript: string): string | null {
  let step: string | null = null;
  for (const line of transcript.split("\n")) {
    const entry = parseEntry(line);
    if (entry !== null) step = entryStep(entry, step);
  }
  return step;
}
