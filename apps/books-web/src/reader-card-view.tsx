import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  type ReaderCard,
  type ReaderFormat,
  appealWords,
  emptyCard,
  entriesFromText,
} from "./reader-card";
import type { ReaderNote } from "./reader-state.server";

const formatChoices: readonly {
  readonly format: ReaderFormat;
  readonly label: string;
}[] = [
  { format: "epub", label: "EPUB, to read in Apple Books" },
  { format: "pdf", label: "PDF, to read here" },
  { format: "either", label: "Either is fine" },
];

function AppealChips(props: {
  readonly chosen: readonly string[];
  readonly onChange: (chosen: readonly string[]) => void;
}) {
  const { chosen, onChange } = props;
  return (
    <div className="reader-chips">
      {appealWords.map((word) => {
        const on = chosen.includes(word);
        return (
          <button
            key={word}
            type="button"
            className="filter-chip"
            aria-pressed={on}
            onClick={() =>
              onChange(
                on ? chosen.filter((each) => each !== word) : [...chosen, word],
              )
            }
          >
            {word}
          </button>
        );
      })}
    </div>
  );
}

function FormatChoice(props: {
  readonly name: string;
  readonly format: ReaderFormat;
  readonly onChange: (format: ReaderFormat) => void;
}) {
  return (
    <div className="reader-formats">
      {formatChoices.map((choice) => (
        <label key={choice.format} className="reader-format">
          <input
            type="radio"
            name={props.name}
            checked={props.format === choice.format}
            onChange={() => props.onChange(choice.format)}
          />
          {choice.label}
        </label>
      ))}
    </div>
  );
}

export function FirstQuestionsView(props: {
  readonly name: string;
  readonly onAnswer: (card: ReaderCard | null) => void;
}) {
  const [loved, setLoved] = useState("");
  const [appeal, setAppeal] = useState<readonly string[]>([]);
  const [format, setFormat] = useState<ReaderFormat>("either");

  function save(event: FormEvent) {
    event.preventDefault();
    props.onAnswer({
      ...emptyCard,
      lovedBooks: entriesFromText(loved),
      appeal,
      format,
    });
  }

  return (
    <form
      className="reader-questions"
      aria-labelledby="first-questions"
      onSubmit={save}
    >
      <h2 id="first-questions">Three quick questions, {props.name}</h2>
      <p className="reader-soft">
        They help the librarian choose for you. Skip any of them.
      </p>
      <label className="reader-field">
        <span>A book you loved lately</span>
        <input
          type="text"
          value={loved}
          maxLength={80}
          onChange={(event) => setLoved(event.target.value)}
        />
      </label>
      <fieldset className="reader-field">
        <legend>How should your next book feel?</legend>
        <AppealChips chosen={appeal} onChange={setAppeal} />
      </fieldset>
      <fieldset className="reader-field">
        <legend>EPUB or PDF?</legend>
        <FormatChoice
          name="first-format"
          format={format}
          onChange={setFormat}
        />
      </fieldset>
      <div className="reader-buttons">
        <button type="submit" className="reader-primary">
          Save
        </button>
        <button
          type="button"
          className="idea"
          onClick={() => props.onAnswer(null)}
        >
          Skip for now
        </button>
      </div>
    </form>
  );
}

export function ReaderNoteView(props: {
  readonly note: ReaderNote;
  readonly onClose: () => void;
}) {
  return (
    <section className="reader-note" aria-labelledby="reader-note-title">
      <h2 id="reader-note-title" className="sr-only">
        A note for you
      </h2>
      {props.note.picture ? (
        <img
          src="/reader-note"
          alt="A comic drawn for you"
          className="reader-note-picture"
        />
      ) : null}
      {props.note.text.split(/\n{2,}/).map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <button type="button" className="reader-primary" onClick={props.onClose}>
        Thank you
      </button>
    </section>
  );
}

type CardDialogProps = {
  readonly open: boolean;
  readonly card: ReaderCard;
  readonly notes: string;
  readonly onSave: (card: ReaderCard) => void;
  readonly onClear: () => void;
  readonly onClose: () => void;
};

function useModal(open: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const shown = dialog.current;
    if (shown === null) return;
    if (open && !shown.open) shown.showModal();
    if (!open && shown.open) shown.close();
  }, [open]);
  return dialog;
}

function CardFields(props: {
  readonly card: ReaderCard;
  readonly onSave: (card: ReaderCard) => void;
  readonly onClose: () => void;
}) {
  const [books, setBooks] = useState(props.card.lovedBooks.join("\n"));
  const [authors, setAuthors] = useState(props.card.lovedAuthors.join("\n"));
  const [avoid, setAvoid] = useState(props.card.avoid.join("\n"));
  const [appeal, setAppeal] = useState(props.card.appeal);
  const [format, setFormat] = useState(props.card.format);

  function save(event: FormEvent) {
    event.preventDefault();
    props.onSave({
      lovedBooks: entriesFromText(books),
      lovedAuthors: entriesFromText(authors),
      appeal,
      avoid: entriesFromText(avoid),
      format,
    });
  }

  return (
    <form onSubmit={save}>
      <label className="reader-field">
        <span>Books you loved, one a line</span>
        <textarea value={books} onChange={(e) => setBooks(e.target.value)} />
      </label>
      <label className="reader-field">
        <span>Authors you love, one a line</span>
        <textarea
          value={authors}
          onChange={(e) => setAuthors(e.target.value)}
        />
      </label>
      <fieldset className="reader-field">
        <legend>How you like a book to feel</legend>
        <AppealChips chosen={appeal} onChange={setAppeal} />
      </fieldset>
      <label className="reader-field">
        <span>Anything you would rather avoid</span>
        <textarea value={avoid} onChange={(e) => setAvoid(e.target.value)} />
      </label>
      <fieldset className="reader-field">
        <legend>EPUB or PDF?</legend>
        <FormatChoice name="card-format" format={format} onChange={setFormat} />
      </fieldset>
      <div className="reader-buttons reader-card-foot">
        <button type="submit" className="reader-primary">
          Save
        </button>
        <button type="button" className="idea" onClick={props.onClose}>
          Close
        </button>
      </div>
    </form>
  );
}

export function ReaderCardDialog(props: CardDialogProps) {
  const dialog = useModal(props.open);
  return (
    <dialog
      ref={dialog}
      className="reader-card"
      aria-labelledby="reader-card-title"
      onClose={props.onClose}
    >
      <header className="reader-card-head">
        <h2 id="reader-card-title">What Bestie Books knows about me</h2>
        <p className="reader-soft">
          Only your reading. You can change or clear it any time.
        </p>
        <button
          type="button"
          className="reader-card-close"
          aria-label="Close"
          onClick={props.onClose}
        >
          ×
        </button>
      </header>
      <div className="reader-card-body">
        {props.open ? (
          <CardFields
            key={JSON.stringify(props.card)}
            card={props.card}
            onSave={props.onSave}
            onClose={props.onClose}
          />
        ) : null}
        <h3>What the librarian reads</h3>
        <pre className="reader-notes">{props.notes}</pre>
        <button type="button" className="idea" onClick={props.onClear}>
          Forget all of this, and my borrowed books
        </button>
      </div>
    </dialog>
  );
}
