import {
  type FormEvent,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { ChatRead } from "./chat-read";
import { chatTitleId } from "./chat-title-view";
import { focusSend } from "./reader-focus";
import { type UnsentMessage, createUnsentMessages } from "./unsent-message";

export const messageBoxId = "message-box";

type MessageBoxRead = {
  readonly draft: string;
  readonly onDraft: (text: string) => void;
  readonly onSend: (event: FormEvent) => void;
  readonly onAsk: (text: string) => void;
};

export function useUnsentMessage(
  read: Pick<ChatRead, "active" | "chat" | "busy" | "search">,
): MessageBoxRead {
  const { active, chat, busy, search } = read;
  const [messages] = useState(() => createUnsentMessages(chat));
  const draft = useSyncExternalStore(
    messages.subscribe,
    messages.read,
    messages.read,
  );
  const empty = active.messages.length === 0;

  useLayoutEffect(() => {
    messages.opened(chat);
  }, [messages, chat]);

  function deliver(message: UnsentMessage, focusAfter: string): void {
    const sending = async () => {
      messages.ended(message, await search(message.text));
    };
    focusSend(empty, () => void sending(), focusAfter);
  }

  function onSend(event: FormEvent): void {
    event.preventDefault();
    if (busy) return;
    const message = messages.takeWritten();
    if (message !== null) deliver(message, messageBoxId);
  }

  function onAsk(text: string): void {
    if (busy) return;
    const message = messages.takeAsked(text);
    if (message !== null) deliver(message, chatTitleId);
  }

  return {
    draft,
    onDraft: messages.write,
    onSend,
    onAsk,
  };
}
