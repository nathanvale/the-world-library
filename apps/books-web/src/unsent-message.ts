export type SendResult = "sent" | "failed" | "busy";

type UnsentOrigin = {
  readonly chat: string;
  readonly turn: number;
};

type FailedEntry = {
  readonly text: string;
  readonly origin: UnsentOrigin;
};

type BoxDraft = {
  readonly text: string;
  readonly failed: UnsentOrigin | null;
};

export type UnsentMessage = {
  readonly text: string;
  readonly origin: UnsentOrigin;
  readonly source: "written" | "asked";
  readonly wasFailed: boolean;
};

export type UnsentMessages = {
  readonly read: () => string;
  readonly subscribe: (listener: () => void) => () => void;
  readonly opened: (chat: string) => void;
  readonly write: (text: string) => void;
  readonly takeWritten: () => UnsentMessage | null;
  readonly takeAsked: (text: string) => UnsentMessage | null;
  readonly ended: (message: UnsentMessage, result: SendResult) => void;
};

function isEmpty(text: string): boolean {
  return text.trim().length === 0;
}

export function createUnsentMessages(firstChat: string): UnsentMessages {
  const listeners = new Set<() => void>();
  const kept = new Map<string, readonly FailedEntry[]>();
  let chat = firstChat;
  let turns = 0;
  let box: BoxDraft = { text: "", failed: null };

  function show(next: BoxDraft): void {
    const cleaned: BoxDraft = isEmpty(next.text)
      ? { text: next.text, failed: null }
      : next;
    if (cleaned.text === box.text && cleaned.failed === box.failed) return;
    box = cleaned;
    for (const listener of listeners) listener();
  }

  function keep(entry: FailedEntry): void {
    const { chat: own } = entry.origin;
    kept.set(
      own,
      [...(kept.get(own) ?? []), entry].toSorted(
        (a, b) => a.origin.turn - b.origin.turn,
      ),
    );
  }

  function comeBack(): void {
    const [oldest, ...later] = kept.get(chat) ?? [];
    if (oldest === undefined || !isEmpty(box.text)) return;
    if (later.length === 0) kept.delete(chat);
    else kept.set(chat, later);
    show({ text: oldest.text, failed: oldest.origin });
  }

  function opened(next: string): void {
    if (next === chat) return;
    chat = next;
    const { failed } = box;
    if (failed !== null) {
      keep({ text: box.text, origin: failed });
      show({ text: "", failed: null });
    }
    comeBack();
  }

  function takeWritten(): UnsentMessage | null {
    const leaving = box;
    if (isEmpty(leaving.text)) return null;
    show({ text: "", failed: null });
    const origin = leaving.failed ?? { chat, turn: (turns += 1) };
    return {
      text: leaving.text,
      origin,
      source: "written",
      wasFailed: leaving.failed !== null,
    };
  }

  function takeAsked(text: string): UnsentMessage | null {
    if (isEmpty(text)) return null;
    return {
      text,
      origin: { chat, turn: (turns += 1) },
      source: "asked",
      wasFailed: false,
    };
  }

  function ended(message: UnsentMessage, result: SendResult): void {
    switch (result) {
      case "sent":
        comeBack();
        return;
      case "failed":
        keep({ text: message.text, origin: message.origin });
        comeBack();
        return;
      case "busy":
        if (message.source === "asked") return;
        if (chat === message.origin.chat && isEmpty(box.text)) {
          show({
            text: message.text,
            failed: message.wasFailed ? message.origin : null,
          });
        } else {
          keep({ text: message.text, origin: message.origin });
          comeBack();
        }
        return;
      default: {
        const unhandled: never = result;
        return unhandled;
      }
    }
  }

  return {
    read: () => box.text,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    opened,
    write: (text) => {
      show({ text, failed: box.failed });
    },
    takeWritten,
    takeAsked,
    ended,
  };
}
