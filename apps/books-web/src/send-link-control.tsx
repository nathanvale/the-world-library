import { useEffect, useRef, useState } from "react";

type Outcome = "shared" | "copied" | "failed";

const told: Record<Outcome, string> = {
  shared: "Shared",
  copied: "Link copied",
  failed: "Couldn't copy the link",
};
const shownFor = 2400;
const unbroken = String.fromCodePoint(0xa0);
let lastTold = "";

function workPageRoute(md5: string): string {
  return `/works/${md5}`;
}

function cancelled(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

async function shareLink(shared: ShareData): Promise<Outcome | null> {
  if (typeof navigator.share === "function" && navigator.canShare(shared)) {
    try {
      await navigator.share(shared);
      return "shared";
    } catch (error) {
      if (cancelled(error)) return null;
    }
  }
  try {
    await navigator.clipboard.writeText(shared.url ?? "");
    return "copied";
  } catch {
    return "failed";
  }
}

function ShareIcon() {
  return (
    <svg className="share-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="share-box"
        d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v7A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H16"
      />
      <path className="share-arrow" d="M12 14.5V3.5M8.5 7 12 3.5 15.5 7" />
      <path className="share-check" d="M7 12.5l3.2 3.2L17 8.8" />
    </svg>
  );
}

export function SendLinkControl(props: {
  readonly md5: string;
  readonly title: string;
  readonly author: string;
}) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function share() {
    const url = new URL(workPageRoute(props.md5), window.location.origin).href;
    const next = await shareLink({
      title: props.title,
      text: `${props.title} by ${props.author}`,
      url,
    });
    if (next === null) return;
    clearTimeout(timer.current);
    setOutcome(null);
    setMessage("");
    requestAnimationFrame(() => {
      const words =
        told[next] === lastTold ? `${told[next]}${unbroken}` : told[next];
      lastTold = words;
      setOutcome(next);
      setMessage(words);
    });
    timer.current = setTimeout(() => {
      setOutcome(null);
      setMessage("");
    }, shownFor);
  }

  return (
    <span className="share">
      <button
        type="button"
        className="pill pill-quiet share-button"
        data-outcome={outcome ?? undefined}
        onClick={() => {
          void share();
        }}
      >
        <ShareIcon />
        Share<span className="sr-only"> {props.title}</span>
      </button>
      <span
        className="share-tip"
        role="status"
        data-outcome={outcome ?? undefined}
      >
        {message}
      </span>
    </span>
  );
}
