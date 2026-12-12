---
name: Bestie Books
description: A quiet household reading room where you ask a librarian for a book and leave with the file.
colors:
  ground-dark: "#000000"
  ground-light: "#ffffff"
  side-dark: "#0b0b0b"
  side-light: "#f9f9f9"
  surface-dark: "#1b1b1b"
  surface-light: "#f4f4f4"
  raised-dark: "#323232"
  raised-light: "#e8e8e8"
  ink-dark: "#ededed"
  ink-light: "#0d0d0d"
  ink-soft-dark: "#afafaf"
  ink-soft-light: "#5d5d5d"
  link-dark: "#63a8f8"
  link-light: "#0066da"
  warn-dark: "#f0b45c"
  warn-light: "#8a4b00"
  selection-dark: "#24467a"
  selection-light: "#b7d6ff"
typography:
  welcome:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "1.5em"
    fontWeight: 400
    lineHeight: 1.2
  title:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "1.05em"
    fontWeight: 600
    lineHeight: 1.35
  chat-title:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "0.9375em"
    fontWeight: 510
    lineHeight: 1.333
  body:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "0.85em"
    fontWeight: 500
    lineHeight: 1.4
  footnote:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "0.75em"
    fontWeight: 400
    lineHeight: 1.333
  cover:
    fontFamily: "ui-serif, New York, Georgia, serif"
    fontSize: "0.66em"
    fontWeight: 600
    lineHeight: 1.18
rounded:
  cover-spine: "0.15em"
  cover: "0.3em"
  row: "0.6em"
  card: "0.8em"
  panel: "1.25em"
  bubble: "1.375em"
  box: "1.625em"
  pill: "9999px"
spacing:
  line: "48em"
  gutter: "1.25em"
  stack: "1.4em"
  side: "16.5em"
  target: "2.75rem"
  send: "2.25em"
components:
  button-primary:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.ground-light}"
    rounded: "{rounded.pill}"
    padding: "0.35em 1.05em"
    height: "{spacing.target}"
  button-quiet:
    backgroundColor: "{colors.raised-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.pill}"
    padding: "0.35em 1.05em"
    height: "{spacing.target}"
  filter-chip:
    backgroundColor: "{colors.ground-light}"
    textColor: "{colors.ink-soft-light}"
    rounded: "{rounded.pill}"
    padding: "0.25em 0.95em"
  filter-chip-pressed:
    backgroundColor: "{colors.raised-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.pill}"
  book-cover:
    textColor: "{colors.ink-light}"
    rounded: "{rounded.cover}"
    width: "5.6em"
  message-box:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.box}"
    padding: "0.5em 0.5em 0.5em 1.25em"
  send-button:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.ground-light}"
    rounded: "{rounded.pill}"
    size: "{spacing.send}"
  asked-bubble:
    backgroundColor: "{colors.raised-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.bubble}"
    padding: "0.625em 1em"
  reader-panel:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.panel}"
    padding: "1.25em"
  reader-card-dialog:
    backgroundColor: "{colors.ground-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.panel}"
    padding: "1.5em"
---

# Design System: Bestie Books

## Overview

**Creative North Star: "The Quiet Reading Room"**. Calm, plain and familiar.

Bestie Books borrows the look of the chat app the household already knows and turns it toward reading. At the default text size its measurements match ChatGPT's (taste/chatgpt, re-measured on chatgpt.com on 12 December 2026): one calm 48em line, 16px text on 26px lines, grey fills instead of lines. The page is pure black at night and plain white by day, following the device setting. The objects with weight are the drawn book covers and the white or black pill that borrows a book (the button says Borrow, because this is a library).

Everything is sized in `em` from one reader scale, so the text size control (Standard, Larger, Largest) grows the whole page together, not just the paragraphs. The browser's own text scaling is left alone; the page never sets a root font size.

**Key Characteristics:**

- Body text starts at 16px on a 26px line, the same as ChatGPT.
- One centred column; a text line is at most 48em.
- Depth comes from fill steps (ground, surface, raised); the drawn cover is the one object with a shadow.
- Pills for every action; 44px touch targets everywhere except the 36px send button and jump arrow.
- The system face, with a serif only on the drawn covers.

## Colors

A neutral grey ladder in two themes, with one blue for links and focus and one amber for warnings.

### Primary

- **Signal Blue** (link-dark, link-light): links, the focus ring, the message box's focus glow, and native control accents. Never a fill for a button.

### Neutral

- **Night Ground and Day Ground** (ground-dark, ground-light): the page itself, and the reader card dialog.
- **Sidebar Ground** (side-dark, side-light): the chat list, one quiet step off the page so the thread reads as the main room.
- **Surface** (surface-dark, surface-light): the message box, the open book pane, notices, and the first-visit panels (your note and the three questions).
- **Raised** (raised-dark, raised-light): the asked bubble, the format chip, quiet pills, the pressed filter chip, the jump arrow.
- **Ink and Soft Ink** (ink, ink-soft): text. Soft ink is for meta lines, labels, placeholders and unpressed filter chips, and still passes 4.5:1 on its surface.
- **Warning Amber** (warn-dark, warn-light): only the icon in a notice; the notice text stays ink.
- **Selection** (selection-dark, selection-light): selected text only.

The drawn covers take their paper from eight hues in OKLCH (light 0.91, chroma 0.03 by day; light 0.34, chroma 0.045 at night). They are the only colour on the page that is not grey or blue, and they stay muted.

### Named Rules

**The One Blue Rule.** Blue means "you can follow this" or "this has focus". It is never decoration.

**The Muted Paper Rule.** Cover hues stay low in chroma so a page of results reads as a shelf, not a sweet shop.

## Typography

**Body Font:** the system face (-apple-system first, so iPad shows San Francisco).

**Cover Font:** the system serif (New York on Apple devices), on drawn covers only.

**Character:** plain and familiar; weight 600 for book titles and buttons that commit, 510 for the chat title, 400 for everything that reads.

### Hierarchy

- **Welcome** (400, 1.5em, 1.2): the empty-chat greeting only (24px at the default size).
- **Title** (600, 1.05em, 1.35): book titles, balanced wrap.
- **Chat title** (510, 0.9375em, 1.333): the chat's name in the top bar (15px).
- **Body** (400, 16px times the reader scale, 1.625): replies and summaries, pretty wrap. The asked bubble sets its own line at 1.5.
- **Label** (500, 0.85em): sidebar labels, card meta, filter chips at 0.9em. Sidebar rows are 0.875em (14px).
- **Footnote** (400, 0.75em, 1.333): the line under the message box only (12px).
- **Cover** (600, 0.66em serif, 1.18; author 500, 0.5em uppercase): text drawn on a cover. It is illustration; the readable title and author sit beside it at full size.

### Named Rules

**The One Scale Rule.** Size type in `em` from the reader scale (1, 1.2, 1.45: 16, 19.2 and 23.2px). A fixed `px` font size breaks the text size control.

**The Familiar Default Rule.** At the Standard size, a measurement that ChatGPT has (text, line, column, message box, bubble, title, footnote) matches it. Reading comfort beyond that comes from the Larger and Largest sizes, not from a bigger default.

## Layout

A three-column grid on wide screens: the chat list (16.5em), the thread, and the open book pane (up to 46em, half the screen). While a book is open on a wide screen the chat list steps aside so the thread and the book share the width. Under 62em the chat list becomes a drawer with a scrim, and the open book covers the screen with its own close button.

The thread column is centred with 1.25em gutters around a 48em line (768px at the default size), so the message box and the replies share one edge. Messages stack 1.4em apart; the asked bubble sits on the right and stops at 70% of the line. The message box is pinned below the thread and pads by the safe-area insets. Book results lay out as a drawn cover (5.6em, 4.8em under 30em) beside its text on a surface card. When the results are narrower than 30em, only the title and author sit beside the cover (which takes at most 27% of the width), everything below runs the full width of the card, and the buttons stretch to fill each row they wrap onto. A card's buttons are a size smaller than elsewhere (36px tall, with an invisible 44px tap area) and sit on the right, with Borrow always last, so the main Borrow and every other edition's Borrow end on one edge. The cover and the title both open the book's page, and the cover flies across to it. On wider cards the cover has a faint reflection, echoing the book page. Filter chips count books, not files, so they agree with the results line, which reads like "21 PDF or EPUB books in English."; a long list ends with "Show 15 more books". Tapping a chip never scrolls with animation: only the cards move. If the reader was at the very end, the thread stays pinned to the end; otherwise the first card still on screen keeps its place (held for 1.5 seconds while covers and descriptions settle, released as soon as the reader scrolls), unless the shorter or re-sorted list cannot reach that spot, in which case it stops at the top or the end. The loading placeholder's stars stay still. Results fade in only the first time a search arrives; coming back to a chat shows them still. A title tapped in the librarian's reply scrolls to its card and rings it once with an ink outline that fades in, holds, and fades out slowly over 4 seconds, even while the results are still arriving; the card itself does not move. Coming back from a book page returns to the exact scroll position: the thread stays hidden (at most 600ms) until it can land there, so it never shows a wrong spot first. Descriptions that have loaded once show straight away when you come back. Other editions open across the whole card, each row with its details on the left and its buttons on the right; when the list is narrower than 28em, every row stacks the same way.

The book page (`/works/<md5>`) is the one stage in the app: the cover stands on a glow tinted by its own hue, with a reflection, and the title uses the cover serif. It follows the reader's chosen text size. Borrow and Share sit directly under the author, before the description and details, so on a phone the decision is on the first screen; the cover is sized against the screen height to keep it there. Details the catalogue doesn't know (year, language) are left out rather than shown as Unknown. Share sends `/share/<md5>`, a public link: Messages and other apps read the title, author and cover from it for their preview, and a person who opens it lands on the signed-in book page.

## Elevation & Depth

Flat. Depth is the fill ladder: ground, then surface, then raised. Fields carry an inset 1px hairline (the message box, the jump arrow, idea pills, unpressed filter chips) so they read as fields on any ground. The reader card dialog dims the page behind it with a 45% black scrim.

### Shadow Vocabulary

- **Cover lift** (`box-shadow: 0 1px 1.5px rgb(0 0 0 / 0.2), 0 0.5em 1em -0.45em rgb(0 0 0 / 0.45)`): drawn book covers only, so they sit on the page like objects.

### Named Rules

**The Only Objects Rule.** No drop shadows, except under a drawn cover. If anything else needs to stand forward, move it one step up the fill ladder.

## Shapes

Soft and round, in seven steps. Covers 0.3em with a 0.15em spine edge, rows and the editions disclosure 0.6em, cards, notices and the librarian's notes 0.8em, first-visit panels and the reader card dialog 1.25em, the asked bubble 1.375em, the message box 1.625em (exactly half its height), and every action and chip a full pill. No borders except the hairline on fields and the rule between title and author on a drawn cover.

## Components

### Buttons

- **Shape:** full pill, at least 44px tall.
- **Primary:** ink fill with ground text (white on black at night, black on white by day). Borrow, Save and "Thank you" use it. A book card has one primary: the best edition's Borrow.
- **Quiet:** raised fill with ink text. Read here, Share and the Borrow on each other edition use it.
- **Icon buttons:** transparent, 44px square, 0.6em corners, hover fill.
- **Pressed:** every button dims to 86% brightness while pressed and settles in 100ms when motion is allowed.
- **Focus:** a 2px Signal Blue outline, 2px offset, on keyboard focus only.

### Chips

- **Filter chips:** a pill on the page ground with a hairline and soft ink; hover fills, pressed takes the raised fill and ink. Formats come first, then a gap, then languages, each with its count.
- **Format chip:** uppercase, weight 600, raised fill, on the meta line of a result.
- **Appeal chips** on the first-visit questions use the filter chip style.

### Book result

- A drawn cover on the left, then the meta line (format chip, year and size in soft ink), the title, the author in soft ink, and the actions. Other editions fold away under a disclosure row in soft ink.

### Drawn cover

- A 2:3 board in a muted paper hue, a soft sheen from the top left, a darker spine on the left edge, and the cover lift shadow. The title is set in the serif, clamped to five lines; the author sits under a hairline rule in small uppercase. It stands in for a real cover and crossfades to one when there is one.

### Message box

- Surface pill (52px tall at the default size) with an inset hairline, a growing text area on a 26px line, and a 36px round send button in ink. Enter sends; Shift+Enter adds a line; Enter while composing with an input method does nothing.
- **Jump to latest:** when the reader scrolls up from the end, a 36px round arrow on the raised fill with a hairline floats centred just above the message box. It scrolls the thread to the end (smoothly unless motion is reduced), hides, and puts focus back in the message box.
- **Follow:** the thread stays pinned to its end while it grows (new replies, covers loading, filters) unless the reader has scrolled away. A new question always returns it to the end. Only the thread scrolls; the page itself never does.

### Reader card dialog

- A modal on the page ground with 1.25em corners, at most 36rem wide, over a dimmed page. It shows what Bestie Books knows about the reader as editable fields, then the librarian's exact notes on a surface block in small type, then the "Forget all of this" action.

### First-visit panels

- Your note (with its picture at 0.8em corners) and the three questions sit in the thread as surface panels with 1.25em corners. They replace the idea pills while they show.

### Navigation

- The chat list sits on the sidebar ground. Rows are text on transparent, 0.6em corners, a hover fill, and a stronger fill for the current chat. "What Bestie Books knows about me" and "Borrowed books" live here too. The first opens the reader card in a modal panel on the surface fill with a hairline edge and a soft shadow over a dimmed, blurred page: a header that stays at the top with the title and a close button, the choices stacked one per row, and Save with Close pinned to the bottom while the form scrolls.

### Text size control

- Three "A" buttons of rising size in a surface pill; the pressed one gets a lifted fill and a hairline. The choice is saved on the device.

## Do's and Don'ts

### Do

- **Do** size everything in `em` so the text size control scales it.
- **Do** match ChatGPT's measurement at the Standard size when it has one.
- **Do** keep touch targets at least 44px (2.75rem); the 36px send button and jump arrow are the exceptions.
- **Do** write errors that name the problem and the next step.
- **Do** use authored inline SVG for icons, with `aria-hidden` and a label on the button.

### Don't

- **Don't** add drop shadows outside drawn covers, borders around cards, or coloured text.
- **Don't** use weights above 600.
- **Don't** let a text line run wider than 48em.
- **Don't** set a font size on `html` or `:root`.
- **Don't** use the cover serif anywhere but a drawn cover and the book page's title, the one place a book is staged on its own.
