---
name: Books
description: A quiet household reading room where you ask a librarian for a book and leave with the file.
colors:
  ground-dark: "#000000"
  ground-light: "#ffffff"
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
typography:
  welcome:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "1.6em"
    fontWeight: 400
    lineHeight: 1.2
  title:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "1.05em"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "-apple-system, ui-sans-serif, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "0.85em"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  row: "0.6em"
  card: "0.8em"
  bubble: "1.3em"
  box: "1.6em"
  pill: "9999px"
spacing:
  column: "40em"
  gutter: "1.25em"
  stack: "1.4em"
  target: "2.75rem"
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
  book-card:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.card}"
    padding: "1em 1.15em 1.1em"
  message-box:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.box}"
    padding: "0.4em 0.4em 0.4em 1.1em"
  asked-bubble:
    backgroundColor: "{colors.raised-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.bubble}"
    padding: "0.55em 1em"
---

# Design System: Books

## Overview

**Creative North Star: "The Quiet Reading Room"**. Calm, large and plain.

Books borrows the look of the chat app the household already knows (taste/chatgpt is the measured source) and turns it toward reading: one calm column, large text, and grey fills instead of lines. The page is pure black at night and plain white by day, following the device setting. The only objects with weight are the book cards and the white or black pill that downloads a book.

Everything is sized in `em` from one reader scale, so the text size control (Standard, Larger, Largest) grows the whole page together, not just the paragraphs. The browser's own text scaling is left alone; the page never sets a root font size.

**Key Characteristics:**

- Body text starts at 18px with a 1.6 line height.
- One centred column, at most 40em wide.
- Depth comes from fill steps (ground, surface, raised), never from shadows.
- Pills for every action; 44px minimum touch targets.
- The system face only.

## Colors

A neutral grey ladder in two themes, with one blue for links and focus and one amber for warnings.

### Primary

- **Signal Blue** (link-dark, link-light): links, the focus ring, the message box's focus glow, and native control accents. Never a fill for a button.

### Neutral

- **Night Ground and Day Ground** (ground-dark, ground-light): the page itself.
- **Surface** (surface-dark, surface-light): book cards, the message box, the open book pane, notices.
- **Raised** (raised-dark, raised-light): the asked bubble, the format chip, quiet pills.
- **Ink and Soft Ink** (ink, ink-soft): text. Soft ink is for meta lines, labels and placeholders, and still passes 4.5:1 on its surface.
- **Warning Amber** (warn-dark, warn-light): only the icon in a notice; the notice text stays ink.

### Named Rules

**The One Blue Rule.** Blue means "you can follow this" or "this has focus". It is never decoration.

## Typography

**Body Font:** the system face (-apple-system first, so iPad shows San Francisco).

**Character:** plain and large; weight 600 for book titles, 400 for everything else that reads.

### Hierarchy

- **Welcome** (400, 1.6em, 1.2): the empty-chat question only.
- **Title** (600, 1.05em, 1.35): book titles, balanced wrap.
- **Body** (400, 18px times the reader scale, 1.6): replies and summaries, pretty wrap.
- **Label** (500, 0.85em): sidebar labels, card meta. The smallest text on the page is 0.8em of body (14.4px), so nothing drops below 14px.

### Named Rules

**The One Scale Rule.** Size type in `em` from the reader scale (1, 1.2, 1.45). A fixed `px` font size breaks the text size control.

## Layout

A three-column grid on wide screens: the chat list (16.5em), the thread, and the open book pane (up to 46em, half the screen). While a book is open on a wide screen the chat list steps aside so the thread and the book share the width. Under 62em the chat list becomes a drawer with a scrim, and the open book covers the screen with its own close button. The thread column is centred at 40em with 1.25em gutters; messages stack 1.4em apart. The message box is pinned below the thread and pads by the safe-area insets.

## Elevation & Depth

Flat. Depth is the fill ladder: ground, then surface, then raised. The one exception is the message box, which carries an inset 1px hairline so it reads as a field on any ground.

### Named Rules

**The No Shadow Rule.** No drop shadows. If something needs to stand forward, move it one step up the fill ladder.

## Shapes

Soft and round. Rows 0.6em, cards and notices 0.8em, the asked bubble 1.3em, the message box 1.6em, and every action a full pill. No borders except the hairline on the message box and on idea pills.

## Components

### Buttons

- **Shape:** full pill, at least 44px tall.
- **Primary:** ink fill with ground text (white on black at night, black on white by day). Download and Save use it.
- **Quiet:** raised fill with ink text. Read here uses it.
- **Icon buttons:** transparent, 44px square, 0.6em corners, hover fill.
- **Focus:** a 2px Signal Blue outline, 2px offset, on keyboard focus only.

### Book card

- Surface fill, 0.8em corners, no border. Format chip (uppercase, raised fill), year and size in soft ink, the title, the author in soft ink, then the actions.

### Message box

- Surface pill with an inset hairline, a growing text area, and a round send button in ink. Enter sends; Shift+Enter adds a line; Enter while composing with an input method does nothing.

### Navigation

- Sidebar rows are text on transparent, 0.6em corners, a hover fill, and a stronger fill for the current chat.

### Text size control

- Three "A" buttons of rising size in a surface pill; the pressed one gets the ground fill and a hairline. The choice is saved on the device.

## Do's and Don'ts

### Do

- **Do** size everything in `em` so the text size control scales it.
- **Do** keep touch targets at least 44px (2.75rem).
- **Do** write errors that name the problem and the next step.
- **Do** use authored inline SVG for icons, with `aria-hidden` and a label on the button.

### Don't

- **Don't** add drop shadows, borders around cards, or coloured text.
- **Don't** use weights above 600.
- **Don't** let a text line run wider than 40em.
- **Don't** set a font size on `html` or `:root`.
