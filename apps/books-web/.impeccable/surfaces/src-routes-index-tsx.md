---
version: 1
slug: "src-routes-index-tsx"
primary_target: "src/routes/index.tsx"
related_targets: ["src/chat-thread-view.tsx","src/book-card-view.tsx"]
---

## Surface

The books chat at `/` (`apps/books-web/src/routes/index.tsx`). Mode: Operate. Melanie asks the librarian for a book and leaves with a file for Apple Books. iPad first, by touch, portrait and landscape.

## Direction contract

THESIS: A quiet reading room that works like the chat app she already knows. It refuses the chat-app default of tiny grey text and busy chrome: the text is large, there is only one column, and the books are the only objects on the page.

OWN-WORLD: ChatGPT's dark world, pinned by Nathan (taste/chatgpt): pure black ground, #ededed and #afafaf ink, grey fills instead of lines (#1b1b1b box, #323232 bubble), pills for controls, the system face, plus a light twin for daylight. The one colour is the link blue, which also carries focus.

STORY: She types or taps a suggestion. The librarian answers in a sentence, and book cards follow. She taps Download, and the iPad offers Books.

FIRST VIEWPORT: An empty chat. "What would you like to read?" sits in the middle at 1.6em, with the message box directly under it, both in a 40em column, and three suggestion pills below that. In the top bar: chats on the left, text size on the right.

FORM: Pinned by Nathan (taste/chatgpt), so no roll: a pinned direction beats the roll. Standard chat layout (side list, thread, pinned box). seed: none (pinned)

Signature move: the empty-state box glides down to its pinned place when the first message is sent (220ms, cubic-bezier(.2,.8,.2,1)). The text size control rescales the whole page in place.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
