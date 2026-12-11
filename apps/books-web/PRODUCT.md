# Product

<!-- impeccable:product-schema 1 -->

Product record for `books.nathanvale.com` (`apps/books-web`). It holds
product truth only: who it is for, what job it does, and what must stay
true. Visual decisions live elsewhere.

Status: draft, 11 December 2026. Melanie's reading habits come from
Nathan, 11 December 2026. Facts marked _(to confirm)_ are still guesses.

## Platform

web

## Users

- **Melanie (primary).** Nathan's partner, at home. She reads in Apple
  Books on her iPad, so the iPad is the main device; phone and laptop
  still work. She wears reading glasses. She is a reader, not a technical
  user _(to confirm)_. She should never see a terminal, a tool name, an
  MD5 or an error code.
- **Nathan (operator).** Runs the engine on the Mac mini, holds the
  catalog key, watches quota and cost. He uses the site too, but it is not
  designed around him.
- Only Nathan and Melanie may ever sign in (Nathan, 11 December 2026).
  Access is Google sign-in through Cloudflare Access; the Access policy
  must allow these two people and nobody else.

## Job to be done

When Melanie is curious about a subject, usually psychology or
something quirky such as hypnosis, she wants to describe it in her own
words and end up with a good book open in Apple Books on her iPad,
without searching sites, judging editions or handling files herself.

Two kinds of request, with different success shapes:

- **Exploratory search (most of the time):** "a readable book about
  hypnosis". Success is a short, trustworthy shortlist with a sentence on
  why each is worth reading, and one confident pick.
- **Known-item search (sometimes):** a title she has heard of. Success is
  the right edition, as an epub, in one or two turns.

## Product Purpose

A household librarian she can talk to. For a subject, it does what a
readers' adviser does: asks what kind of read she wants (practical,
story-led, academic) and suggests a few books. For a title, it asks the
one question that tells two editions apart. Then it searches a
63-million-record catalog, picks the best copy, and hands her a file. Success is a book on her device that she is glad she
asked for, not a long list of results.

Leading measure: **time from first message to saved book**, and how
many turns it took. Guardrail measures: downloads refused for quota,
failed or wrong-format files, and chats where she gave up.

## Positioning

Public stores sell what they stock and library apps lend what the library
licenses. This librarian reaches a far larger catalog, knows this one
household, and answers in plain words. A neighbouring product cannot copy
"it knows Melanie, and Nathan stands behind it".

## Operating Context

- Melanie reaches it at `books.nathanvale.com` after Google sign-in.
- Each chat is a Claude Code session in a herdr-core terminal on Nathan's
  Mac mini. It can use only the books tools: `search_catalog`,
  `get_catalog_record`, `download_library_file`, `list_pending_downloads`.
- The engine is `books-mcp.nathanvale.com`: a catalog index on an
  external drive plus a verified download through a signed link.
- Daily download quota: 50 fast downloads.
- Reading: Apple Books on her iPad. Epub is the preferred format because
  its text reflows to any size; pdf is a fallback because its text stays
  small on a tablet. Kindle is not part of the job.
- The job ends with the book open in Apple Books (Nathan, 11 December
  2026: opening straight in Books is the better experience). A download
  that opens in the browser or leaves a file in Downloads for her to find
  falls short. A website cannot open Books by itself, so the target is
  the fewest taps: one tap that offers "Open in Books", or the iPad share
  sheet with Books in it _(unproven on her iPad)_.

## Capabilities and Constraints

Working today (PR #18, local only):

- Chat with the librarian; replies come from the session log, never the
  screen.
- Book cards from real catalog results: format, title, year, author,
  size.
- Download through a signed link; the file is MD5-verified.
- The librarian refuses anything outside the books tools (shell, files,
  web), proven by test.

Decided (Nathan, 11 December 2026): a PDF can be read in the right
column; an EPUB opens in Apple Books only. For an EPUB, View book and
Download both hand the file to the device as a books-web attachment, so
the iPad offers Apple Books. No in-site EPUB reader.
An in-site EPUB reader cannot stop script inside a book from running as
books-web on iPad Safari.

Constraints that future work must keep:

- The catalog key stays on the server, never in the browser.
- The librarian has the books tools only and cannot widen its own
  permissions.
- Every chat costs model usage on Nathan's account.
- Large files must finish inside Cloudflare's 100-second limit
  _(unproven)_.

Open product decisions:

- Which hand-off reaches Apple Books in the fewest taps on her iPad: a
  download link sent as an epub attachment, or the share sheet. Test
  both on her iPad before choosing.
- Whether a chat and its books are kept between visits (today a reload
  loses the list).

- What she sees when the quota runs out or the Mac mini is off.

## Brand Commitments

- The voice is a warm, brief household librarian: plain words, one or two
  sentences, then the cards do the talking.
- Errors say what happened and what to do next, in her terms, for
  example "Today's 50 downloads are used up. Try again tomorrow."
- No technical vocabulary on screen: no "MCP", "tool", "session", "MD5".

## Evidence on Hand

- Real catalog results and a real verified download (PR #18 evidence:
  "Nigella Express", "Rhythms of the Brain").
- Lockdown refusal transcript (PR #18).
- No quotes from Melanie, no usage data, no testimonials yet. Do not
  invent them.

## Product Principles

1. **One right book beats ten results.** The librarian narrows before it
   lists.
2. **Ask before guessing.** One clarifying question is cheaper than a
   wrong download, which costs quota.
3. **Her words, her iPad.** Formats, wording and errors fit how she
   reads (epub in Apple Books), not how the catalog is stored.
4. **Safe by construction.** The librarian can only search and fetch
   books; trust comes from what it cannot do.
5. **Calm when things fail.** Quota, an offline engine or a slow file
   each get a plain sentence and a next step.

## Accessibility & Inclusion

- **Text size she controls.** Melanie wears reading glasses. Bigger
  text helps, and she must be able to change the text size easily, at
  any time, from inside the site, without browser settings. The layout
  must hold together at large sizes.
- **iPad first, by touch.** Every action works by tap on a tablet held in
  portrait or landscape; phone and laptop still work.
- **Books she can read comfortably.** Prefer epub over pdf so Apple Books
  can enlarge the text.
