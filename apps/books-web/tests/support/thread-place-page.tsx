import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { useThreadFollow } from "../../src/reader-focus";

export const threadPlacePage = import.meta.path;
export const threadPlace = "reopened-chat";

const notes = Array.from({ length: 24 }, (_, index) => ({
  id: `note-${String(index + 1)}`,
  text: `Plain reading note number ${String(index + 1)} for a quiet winter afternoon by the window. `.repeat(
    4,
  ),
}));

function ThreadPlaceView() {
  const [asked, setAsked] = useState(1);
  const follow = useThreadFollow(
    `${String(notes.length)}:false:`,
    `${threadPlace}:${String(asked)}`,
    threadPlace,
  );
  return (
    <div
      style={{
        display: "grid",
        height: "100vh",
        gridTemplateRows: "minmax(0, 1fr) auto",
      }}
    >
      <section
        aria-label="Chat"
        className="thread"
        ref={follow.box}
        onScroll={follow.onScroll}
        onClick={follow.onPress}
        style={{ overflowY: "auto", padding: "16px" }}
      >
        <div className="messages">
          {notes.map((note) => (
            <p
              key={note.id}
              id={note.id}
              className="said"
              style={{ margin: "0 0 24px" }}
            >
              {note.text}
            </p>
          ))}
          <div ref={follow.end} />
        </div>
      </section>
      <button
        type="button"
        onClick={() => {
          setAsked((previous) => previous + 1);
        }}
      >
        Ask
      </button>
    </div>
  );
}

if (typeof document !== "undefined") {
  const mount = document.getElementById("page");
  if (mount !== null) {
    createRoot(mount).render(
      <StrictMode>
        <ThreadPlaceView />
      </StrictMode>,
    );
  }
}
