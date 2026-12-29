import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  memo,
  useMemo,
  useRef,
} from "react";
import { type BookCard, fileLinkRoute } from "./book-card";
import { DownloadControl } from "./book-card-view";
import { type FilterChip, startFilter } from "./book-filter";
import { type ThreadFilter, FilterChips } from "./book-filter-view";
import {
  type WorkLinks,
  WorkLinkText,
  threadAppeal,
  threadWorkLinks,
} from "./book-work-link";
import { BookSearchView } from "./book-work-view";
import {
  type ChatMessage,
  type Chat,
  readerFailure,
  readerMessageCount,
} from "./chat-thread";
import { placeKey, useThreadFollow } from "./reader-focus";
import { useStreamTiming } from "./stream-timing";
import { ScriptOnce } from "@tanstack/react-router";

type ThreadProps = {
  readonly chat: Chat;
  readonly busy: boolean;
  readonly draft: string;
  readonly onDraft: (text: string) => void;
  readonly onSend: (event: FormEvent) => void;
  readonly onAsk: (text: string) => void;
  readonly onOpen: (book: BookCard) => void;
  readonly filtering: ThreadFilter;
  readonly onFilter: (chip: FilterChip) => void;
  readonly greeting: string;
  readonly ideas: readonly string[];
  readonly intro: ReactNode;
};

function NoticeIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="8.5"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M12 7.5v5.25"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="12" cy="16.25" r="1.1" fill="currentColor" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 19V5.5M6 11.5l6-6 6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Emphasis(props: { readonly text: string; readonly links: WorkLinks }) {
  const parts = props.text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, index) => {
    const key = `${String(index)}-${part}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key}>
          <WorkLinkText text={part.slice(2, -2)} links={props.links} />
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={key}>
          <WorkLinkText text={part.slice(1, -1)} links={props.links} />
        </em>
      );
    }
    return <WorkLinkText key={key} text={part} links={props.links} />;
  });
}

const SettledEmphasis = memo(function SettledEmphasis(props: {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly links: WorkLinks;
}) {
  return (
    <Emphasis
      text={props.text.slice(props.start, props.end)}
      links={props.links}
    />
  );
});

function RevealingSaid(props: {
  readonly text: string;
  readonly blocks: readonly number[];
  readonly cut: number;
  readonly links: WorkLinks;
}) {
  const starts = [0];
  for (const block of props.blocks) {
    if (block > props.cut) break;
    starts.push(block);
  }
  const settled = starts.at(-1) ?? 0;
  return (
    <p className="said" data-revealing="" aria-busy="true">
      {starts.slice(1).map((end, index) => (
        <SettledEmphasis
          key={end}
          text={props.text}
          start={starts[index] ?? 0}
          end={end}
          links={props.links}
        />
      ))}
      <Emphasis
        text={props.text.slice(settled, props.cut)}
        links={props.links}
      />
    </p>
  );
}

function Notice({ text }: { readonly text: string }) {
  return (
    <p className="notice">
      <NoticeIcon />
      <span>{text}</span>
    </p>
  );
}

const noLinks: WorkLinks = new Map();

function ThreadMessage({
  message,
  filtering,
  onOpen,
  links,
  appeal,
  paced,
}: {
  readonly paced: boolean;
  readonly message: ChatMessage;
  readonly filtering: ThreadFilter;
  readonly onOpen: (book: BookCard) => void;
  readonly links: WorkLinks;
  readonly appeal: ReadonlyMap<string, string>;
}) {
  if (message.kind === "asked") {
    return (
      <p className="asked" data-sending={message.sending === true}>
        {message.text}
      </p>
    );
  }
  if (message.kind === "said") {
    return (
      <p className="said" data-paced={paced ? "" : undefined}>
        <Emphasis text={message.text} links={links} />
      </p>
    );
  }
  if (message.kind === "file") {
    return (
      <div className="said book-actions">
        <DownloadControl
          md5={message.link.md5}
          route={fileLinkRoute(message.link)}
          plain="Save the book to this iPad"
          named=""
        />
      </div>
    );
  }
  if (message.kind === "problem") {
    return <Notice text={readerFailure(message.text)} />;
  }
  const latest = message.id === filtering.id;
  return (
    <BookSearchView
      place={message.id}
      appeal={appeal}
      search={message.search}
      filter={latest ? filtering.filter : startFilter(message.search.books)}
      fresh={latest && !filtering.touched}
      named={latest}
      onOpen={onOpen}
    />
  );
}

function ThreadEntry(props: {
  readonly message: ChatMessage;
  readonly reveal: ReturnType<typeof useStreamTiming>;
  readonly filtering: ThreadFilter;
  readonly onOpen: (book: BookCard) => void;
  readonly links: WorkLinks;
  readonly appeal: ReadonlyMap<string, string>;
}) {
  const { message, reveal } = props;
  const index = reveal.fresh.get(message.id);
  if (index !== undefined && index >= reveal.shown.count) return null;
  const cut = index === reveal.shown.count - 1 ? reveal.shown.cut : null;
  if (cut !== null && message.kind === "said") {
    return (
      <RevealingSaid
        text={message.text}
        blocks={reveal.textOf(message).blocks}
        cut={cut}
        links={props.links}
      />
    );
  }
  return (
    <ThreadMessage
      message={message}
      filtering={props.filtering}
      onOpen={props.onOpen}
      links={props.links}
      appeal={props.appeal}
      paced={reveal.paced.has(message.id)}
    />
  );
}

function WorkingNote(props: {
  readonly working: boolean;
  readonly step: string | null;
  readonly quiet: boolean;
}) {
  const step = (props.step ?? "The librarian is looking.").replace(/\.$/, "");
  return (
    <p
      key={step}
      className="working"
      data-quiet={props.quiet || !props.working}
    >
      {step}
      <span>.</span>
      <span>.</span>
      <span>.</span>
    </p>
  );
}

function MessageBox(props: ThreadProps) {
  const form = useRef<HTMLFormElement>(null);
  const empty = props.draft.trim().length === 0;

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    form.current?.requestSubmit();
  }

  return (
    <form
      ref={form}
      className="box"
      style={{ viewTransitionName: "dock" }}
      onSubmit={props.onSend}
    >
      <label className="sr-only" htmlFor="message-box">
        Message
      </label>
      <textarea
        id="message-box"
        rows={1}
        enterKeyHint="send"
        placeholder="Ask for a book by title, author or topic"
        value={props.draft}
        onChange={(event) => props.onDraft(event.target.value)}
        onKeyDown={submitOnEnter}
      />
      <button
        type="submit"
        className="send"
        aria-label="Send"
        disabled={props.busy || empty}
      >
        <SendIcon />
      </button>
    </form>
  );
}

function Welcome(props: ThreadProps) {
  return (
    <div className="welcome column">
      {props.intro}
      <h2>{props.greeting}</h2>
      <MessageBox {...props} />
      <ul
        className="ideas"
        aria-label="Ideas to try"
        hidden={props.intro !== null}
      >
        {props.ideas.map((idea) => (
          <li key={idea}>
            <button
              type="button"
              className="idea"
              aria-disabled={props.busy}
              onClick={() => props.onAsk(idea)}
            >
              {idea}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ThreadSkeleton() {
  return (
    <div
      className="messages column skeleton"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <p className="asked">A question about a book</p>
      <p className="said">
        A reply from the librarian that runs over a few lines, the way a real
        answer does when it lists the editions it found.
      </p>
    </div>
  );
}

export function ThreadFollowControl(props: {
  readonly onJump: () => void;
  readonly fresh: boolean;
}) {
  return (
    <button
      type="button"
      className="jump-to-latest"
      data-fresh={props.fresh}
      aria-label={
        props.fresh ? "Jump to the new reply" : "Jump to the latest message"
      }
      onClick={(event) => {
        props.onJump();
        event.currentTarget
          .closest(".dock")
          ?.querySelector("textarea")
          ?.focus({ preventScroll: true });
      }}
    >
      <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
        <path
          d="M12 5v14M5 12l7 7 7-7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function settlingOnServer(): "" | undefined {
  return typeof window === "undefined" ? "" : undefined;
}

function ThreadPlaceScript(props: { readonly place: string }) {
  const key = JSON.stringify(placeKey(props.place));
  return (
    <ScriptOnce>{`(function(){var t=document.querySelector(".thread[data-settling]");if(t===null)return;try{var s=sessionStorage.getItem(${key});if(s===null||s==="end"){t.scrollTop=t.scrollHeight;return}var p=s.split("|"),c=p[1]?document.getElementById(p[1]):null;t.scrollTop=c&&t.contains(c)?Math.round(t.scrollTop+c.getBoundingClientRect().top-t.getBoundingClientRect().top-Number(p[2])):Number(p[0])}finally{delete t.dataset.settling}})()`}</ScriptOnce>
  );
}

export function ChatThreadView(props: ThreadProps) {
  const { chat } = props;
  const count = chat.messages.length;
  const working = props.busy || chat.state === "working";
  const follow = useThreadFollow(
    `${String(count)}:${String(working)}:${chat.step ?? ""}`,
    `${chat.id}:${String(readerMessageCount(chat.messages))}`,
    chat.session ?? chat.id,
  );
  const links = useMemo(() => threadWorkLinks(chat.messages), [chat.messages]);
  const appeal = useMemo(() => threadAppeal(chat.messages), [chat.messages]);
  const reveal = useStreamTiming(
    chat.messages,
    chat.session ?? chat.id,
    !working,
    (message) => [...(links.get(message.id) ?? noLinks).keys()],
  );

  if (count === 0 && chat.session !== null) {
    return (
      <>
        <section aria-label="Chat" className="thread">
          <ThreadSkeleton />
        </section>
        <div className="dock column">
          <MessageBox {...props} />
        </div>
      </>
    );
  }

  if (count === 0 && !working) {
    return (
      <>
        <section aria-label="Chat" className="thread">
          <Welcome {...props} />
        </section>
        <div />
      </>
    );
  }

  return (
    <>
      <section
        aria-label="Chat"
        className="thread"
        tabIndex={0}
        data-settling={settlingOnServer()}
        ref={follow.box}
        onScroll={follow.onScroll}
        onClick={follow.onPress}
      >
        <div className="messages column" aria-busy={working}>
          {chat.messages.map((message) => (
            <ThreadEntry
              key={message.id}
              message={message}
              reveal={reveal}
              filtering={props.filtering}
              onOpen={props.onOpen}
              links={links.get(message.id) ?? noLinks}
              appeal={appeal}
            />
          ))}
          <WorkingNote
            working={working}
            step={chat.step}
            quiet={reveal.fresh.size > 0}
          />
          {chat.waitingFor !== null ? (
            <Notice
              text={`The librarian needs Nathan before going on: ${chat.waitingFor}`}
            />
          ) : null}
          <div ref={follow.end} />
        </div>
      </section>
      <div className="dock column">
        {follow.away ? (
          <ThreadFollowControl onJump={follow.jumpToEnd} fresh={follow.fresh} />
        ) : null}
        <FilterChips chips={props.filtering.chips} onPress={props.onFilter} />
        <MessageBox {...props} />
        <p className="dock-note">
          Books come from public catalogues. Check the format before you save.
        </p>
      </div>
      <ThreadPlaceScript place={chat.session ?? chat.id} />
    </>
  );
}
