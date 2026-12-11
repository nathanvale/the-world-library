# Product

<!-- impeccable:product-schema 1 -->

Product record for `books.nathanvale.com` (`apps/books-web`). It holds
product truth only: who it is for, what job it does, and what must stay
true. Visual decisions live elsewhere.

Status: draft, 11 December 2026. Facts marked _(to confirm)_ are Nathan's
best guess and wait on Melanie's answers.

## Platform

web

## Users

- **Melanie (primary).** Nathan's partner, at home, on her phone or
  laptop. She is a reader, not a technical user _(to confirm)_. She should never see a
  terminal, a tool name, an MD5 or an error code.
- **Nathan (operator).** Runs the engine on the Mac mini, holds the
  catalog key, watches quota and cost. He uses the site too, but it is not
  designed around him.
- Nobody else signs in. Access is Google sign-in through Cloudflare
  Access; a books-only policy for these two people is still open (#17).

## Job to be done

When Melanie wants a particular book (or a book about something), she
wants to describe it in her own words and end up with the right file on
the device she reads on, without searching sites, judging editions or
handling files herself.

Two kinds of request, with different success shapes:

- **Known-item search** ("Nigella Express"): success is the right
  edition, in a format her reader opens, in one or two turns.
- **Exploratory search** ("something comforting about baking"): success
  is a short, trustworthy shortlist and one confident pick.
  _(to confirm: which kind she does more)_

## Product Purpose

A household librarian she can talk to. The librarian does the reference
interview (asks the one question that tells two editions or two books
apart), searches a 63-million-record catalog, picks the best copy, and
hands her a file. Success is a book on her device that she is glad she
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
- Reading devices and apps: _(to confirm: Kindle, Apple Books, phone,
  laptop)_. This decides the preferred format (epub or pdf) and whether
  "send to Kindle" is part of the job.

## Capabilities and Constraints

Working today (PR #18, local only):

- Chat with the librarian; replies come from the session log, never the
  screen.
- Book cards from real catalog results: format, title, year, author,
  size.
- Download through a signed link; the file is MD5-verified.
- The librarian refuses anything outside the books tools (shell, files,
  web), proven by test.

Constraints that future work must keep:

- The catalog key stays on the server, never in the browser.
- The librarian has the books tools only and cannot widen its own
  permissions.
- Every chat costs model usage on Nathan's account.
- Large files must finish inside Cloudflare's 100-second limit
  _(unproven)_.

Open product decisions:

- Which formats to prefer, and whether to send to Kindle.
- Whether a chat and its books are kept between visits (today a reload
  loses the list).
- Reading a book inside the site (PDF viewer, EPUB reader) or only
  downloading it.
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
3. **Her words, her devices.** Formats, wording and errors fit how she
   reads, not how the catalog is stored.
4. **Safe by construction.** The librarian can only search and fetch
   books; trust comes from what it cannot do.
5. **Calm when things fail.** Quota, an offline engine or a slow file
   each get a plain sentence and a next step.

## Accessibility & Inclusion

Phone first: every action works one-handed on a small screen.
_(to confirm: any reading or vision needs, such as larger text)_.
