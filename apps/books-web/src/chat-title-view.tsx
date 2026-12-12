import { type Ref, useEffect, useState } from "react";
import { chatDrawerId } from "./conversation-view";

export const chatTitleId = "chat-title";

type TextSize = "standard" | "larger" | "largest";

const textSizeKey = "books-web.text-size";

const textSizes: readonly {
  readonly value: TextSize;
  readonly label: string;
}[] = [
  { value: "standard", label: "Standard text" },
  { value: "larger", label: "Larger text" },
  { value: "largest", label: "Largest text" },
];

export function useTextSize(): readonly [TextSize, (size: TextSize) => void] {
  const [textSize, setTextSize] = useState<TextSize>("standard");
  useEffect(() => {
    const saved = window.localStorage.getItem(textSizeKey);
    setTextSize(
      textSizes.find((size) => size.value === saved)?.value ?? "standard",
    );
  }, []);
  function choose(size: TextSize) {
    setTextSize(size);
    window.localStorage.setItem(textSizeKey, size);
  }
  return [textSize, choose];
}

function SideIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="3.5"
        y="4.5"
        width="17"
        height="15"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path d="M9.5 4.5v15" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

type TitleProps = {
  readonly title: string;
  readonly sideOpen: boolean;
  readonly chatsRef?: Ref<HTMLButtonElement>;
  readonly textSize: TextSize;
  readonly onChats: () => void;
  readonly onTextSize: (size: TextSize) => void;
};

export function ChatTitleView(props: TitleProps) {
  return (
    <header className="top">
      <button
        ref={props.chatsRef}
        type="button"
        className="icon-button only-narrow"
        aria-label="Chats"
        aria-expanded={props.sideOpen}
        aria-controls={chatDrawerId}
        onClick={props.onChats}
      >
        <SideIcon />
      </button>
      <h1 className="top-title" id={chatTitleId} tabIndex={-1}>
        {props.title}
      </h1>
      <div className="text-size" role="group" aria-label="Text size">
        {textSizes.map((size) => (
          <button
            key={size.value}
            type="button"
            aria-label={size.label}
            aria-pressed={props.textSize === size.value}
            onClick={() => props.onTextSize(size.value)}
          >
            A
          </button>
        ))}
      </div>
    </header>
  );
}
