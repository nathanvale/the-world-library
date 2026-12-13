import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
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
  type Conversation,
  readerFailure,
  readerMessageCount,
} from "./chat-thread";
import { placeKey, useThreadFollow } from "./reader-focus";
import { ScriptOnce } from "@tanstack/react-router";

type ThreadProps = {
  readonly conversation: Conversation;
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
}: {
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
      <p className="said">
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
    <ScriptOnce>{`(function(){var t=document.querySelector(".thread[data-settling]");if(t===null)return;try{var s=sessionStorage.getItem(${key});t.scrollTop=s===null||s==="end"?t.scrollHeight:Number(s)}finally{delete t.dataset.settling}})()`}</ScriptOnce>
  );
}

export function ChatThreadView(props: ThreadProps) {
  const { conversation } = props;
  const count = conversation.messages.length;
  const working = props.busy || conversation.state === "working";
  const follow = useThreadFollow(
    `${String(count)}:${String(working)}:${conversation.step ?? ""}`,
    `${conversation.id}:${String(readerMessageCount(conversation.messages))}`,
    conversation.session ?? conversation.id,
  );
  const links = useMemo(
    () => threadWorkLinks(conversation.messages),
    [conversation.messages],
  );
  const appeal = useMemo(
    () => threadAppeal(conversation.messages),
    [conversation.messages],
  );

  if (count === 0 && conversation.session !== null) {
    return (
      <>
        <section aria-label="Conversation" className="thread">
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
        <section aria-label="Conversation" className="thread">
          <Welcome {...props} />
        </section>
        <div />
      </>
    );
  }

  return (
    <>
      <section
        aria-label="Conversation"
        className="thread"
        data-settling={settlingOnServer()}
        ref={follow.box}
        onScroll={follow.onScroll}
        onClick={follow.onPress}
      >
        <div className="messages column">
          {conversation.messages.map((message) => (
            <ThreadMessage
              key={message.id}
              message={message}
              filtering={props.filtering}
              onOpen={props.onOpen}
              links={links.get(message.id) ?? noLinks}
              appeal={appeal}
            />
          ))}
          {working ? (
            <p className="working">
              {(conversation.step ?? "The librarian is looking.").replace(
                /\.$/,
                "",
              )}
              <span>.</span>
              <span>.</span>
              <span>.</span>
            </p>
          ) : null}
          {conversation.waitingFor !== null ? (
            <Notice
              text={`The librarian needs Nathan before going on: ${conversation.waitingFor}`}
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
      <ThreadPlaceScript place={conversation.session ?? conversation.id} />
    </>
  );
}
