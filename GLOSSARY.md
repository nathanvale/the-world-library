# The World Library

This repository owns the domain language for the World Library front-door command-line tool, which resolves fast-download links from a library host and saves verified library files.
Follow [the glossary map](GLOSSARY-MAP.md) if the glossary later splits across contexts.

## Language

Add terms as `**Term**:` followed by their meaning.
Use `_Avoid_:` for words a name must refuse.

### Domain words

**Record Digest**:
The 32-hex-character MD5 identifier of a Library File, used to request a Fast Download Link and verify downloaded bytes. See also **Fast Download Link**, **Library File**.
_Avoid_: Checksum, fingerprint

**Membership Key**:
The secret account credential sent to a Library Host when requesting a Fast Download Link; it is excluded from Download Server requests and all user-facing output. See also **Library Host**, **Fast Download Link**.
_Avoid_: Secret, password, token

**Library Host**:
The base HTTP(S) origin that serves the member fast-download resolution endpoint. See also **Membership Key**, **Download Server**.
_Avoid_: Mirror, backend

**Collection Index**:
A non-negative integer that selects which collection holds a Library File when a Record Digest appears in more than one collection; part of a **Fast Download Request**.
_Avoid_: Bucket

**Server Index**:
A non-negative integer that selects which Download Server serves a Library File; part of a **Fast Download Request**. See also **Download Server**.
_Avoid_: Replica

**Fast Download Request**:
A member request sent to a Library Host to resolve a Fast Download Link for a Record Digest, with an optional Collection Index and Server Index.
_Avoid_: Lookup, inquiry

**Fast Download Link**:
The resolved download URL returned by a Library Host for a Fast Download Request, pointing to a Download Server. See also **Download Server**, **Account Quota**, **Record Digest**.
_Avoid_: Redirect link, fetch link

**Download Server**:
The upstream host that serves Library File bytes for a Fast Download Link without receiving the Membership Key. See also **Library Host**, **Fast Download Link**.
_Avoid_: Partner server, upstream mirror

**Account Quota**:
The member fast-download status summary returned by a Library Host alongside a Fast Download Link. See also **Fast Download Link**, **Membership Key**.
_Avoid_: Allowance, credit

**Library File**:
The downloaded file written to a Destination Path from a Fast Download Link after its bytes match its Record Digest. See also **Record Digest**, **Destination Path**.
_Avoid_: Artifact, payload, blob

**Destination Path**:
The caller-supplied file path or existing directory where a Library File is saved. See also **Library File**.
_Avoid_: Drop path, save location

**Pending Download**:
A recorded download operation that did not reach a confirmed finish, blocking conflicting writes to the same Destination Path until inspected or cleared. See also **Destination Path**.
_Avoid_: Stuck job, orphan

**Catalog Index**:
The read-only Elasticsearch search cluster (`aarecords__*`) queried during a Catalog Search and Catalog Record lookup. See also **Catalog Search**, **Catalog Record**.
_Avoid_: Cluster, shard-store

**Catalog Index Volume**:
The external drive, mounted at `/Volumes/<name>`, that holds the Catalog Index data dir (`WORLD_LIBRARY_DATA_DIR`, default `/Volumes/CatalogIndex/elastic-data`). `index:start` and `index:restart` refuse while it is not mounted, so Elasticsearch never starts on a missing or stale copy. It is not the drive that holds the Library Archive. See also **Catalog Index**, **Library Archive**.
_Avoid_: Disk, data drive

**Catalog Search**:
A stateless read-only metadata query against the Catalog Index that matches free-text queries and optional filters into Catalog Records without downloading file bytes. See also **Catalog Index**, **Catalog Record**.
_Avoid_: Federated lookup

**Search Ranking**:
How a Catalog Search orders its results. `plain` is the Catalog Index's own relevance and the default; `filler-last` moves Filler below every other result, keeping each group in its own order. See also **Catalog Search**, **Filler**.
_Avoid_: Sort, scoring

**Filler**:
A Work made to be found in a Catalog Search rather than to be read: keyword-stuffed, mass-produced or self-published padding. It belongs to the Work, not the Edition: a Work is Filler only when every Edition looks like filler, and one Edition with a Goodreads id or library holdings saves it. See also **Search Ranking**, **Work**.
_Avoid_: Junk, spam, content farm

**Catalog Record**:
A normalized bibliographic metadata document returned from the Catalog Index (`file_unified_data`), carrying display metadata and standard identifiers without file bytes or download links. See also **Catalog Index**, **Catalog Record Identifier**.
_Avoid_: Hit, item

**Catalog Record Identifier**:
The canonical document identifier of a Catalog Record in the Catalog Index (for example `md5:<32-hex>`). See also **Catalog Record**, **Record Digest**.
_Avoid_: Slug, doc-key

**Search Query**:
A non-empty free-text query string supplied by the caller to run a Catalog Search. Part of a **Catalog Search**.
_Avoid_: Prompt, keyword

**Search Limit**:
A bounded positive integer capping the number of Catalog Records returned by a Catalog Search. Part of a **Catalog Search**.
_Avoid_: Page size, top-k

**Search Offset**:
A bounded non-negative integer skipping leading Catalog Records for pagination in a Catalog Search. Part of a **Catalog Search**.
_Avoid_: Cursor, skip

**MCP Server**:
The Streamable HTTP Model Context Protocol server exposing Catalog Search, Catalog Record lookup, Pending Download inspection, Fast Download Link resolution, Library File downloads, and signed file delivery. See also **Catalog Search**, **Catalog Record**, **Pending Download**, **Fast Download Link**, **Library File**.
_Avoid_: Tool bridge, proxy

**Library Archive**:
The permanent directory on the server host where verified Library Files are kept so repeated requests do not spend Account Quota twice. See also **Library File**, **Account Quota**, **Destination Path**.
_Avoid_: Cache, temp-store

**Signed Download Link**:
The short-lived HMAC-signed HTTPS URL returned by the MCP Server that delivers a Library File as a browser attachment download. See also **MCP Server**, **Library File**.
_Avoid_: Temp URL, presigned blob

**Tool Call Log**:
The pair of structured lines the MCP Server writes for each tool call: one when the call starts and one when it finishes, carrying the tool name, duration, outcome and cause code. It never carries tool arguments, results, keys or Signed Download Links, so a hung call shows as a start line with no finish. See also **MCP Server**, **Signed Download Link**.
_Avoid_: Access log, audit trail

**Household File**:
The private file on the server host that lists who may use Bestie Books: each Reader's id, name and sign-in email, with the Cloudflare Access team domain and application audience. It stays out of the repository. See also **Access Assertion**, **Reader Card**.
_Avoid_: Roster

**Access Assertion**:
The signed JSON Web Token (JWT) Cloudflare Access sends with every signed-in request (the `Cf-Access-Jwt-Assertion` header). books-web checks its signature, audience, issuer and expiry before trusting the email it names. See also **Household File**.
_Avoid_: Login cookie

**Reader**:
A person listed in the Household File who signs in to Bestie Books. Each Reader has their own Chats, Reader Card and Shelf. See also **Household File**, **Chat**.
_Avoid_: Member, account holder

**Librarian**:
The agent a Reader talks to in a Chat: it searches the catalogue and suggests books. See also **Chat**, **Agent Session**.
_Avoid_: Bot, assistant

**Chat**:
One exchange between a Reader and the Librarian, kept as a transcript, with its own address. It belongs to one Reader, and a new Chat exists only in the Reader's browser until its first message creates it. See also **Agent Session**, **Reader Card**.
_Avoid_: Conversation

**Agent Session**:
The Librarian's run that keeps one Chat's transcript; its id is the Chat's address. Part of a **Chat**. See also **Librarian**.
_Avoid_: Agent run

**Reader Card**:
The book-only facts a Reader keeps about their reading: books and authors they loved, how they like a book to feel (its **Appeal**), what they would rather avoid, and EPUB or PDF. The Reader can see, change and discard it, and nothing else about them is stored. See also **Shelf**, **Appeal**.
_Avoid_: Profile, dossier

**Appeal**:
Why a reader enjoys a book (its pace, tone, characters or setting) rather than its subject, as readers' advisory librarians use the word.
_Avoid_: Genre, mood

**Shelf**:
The books one Reader borrowed or read here in Bestie Books, newest first, shown as "Borrowed books". The librarian reads its recent titles to choose read-alikes. See also **Reader Card**.
_Avoid_: Bookcase

**Work**:
One book as Bestie Books shows it: the Catalog Records that share a title and author, gathered onto one card whatever their format or year. See also **Edition**, **Enrichment**.
_Avoid_: Listing, book group

**Edition**:
One Catalog Record within a Work: a single file in one format, from one year and publisher. See also **Work**, **Catalog Record**.
_Avoid_: Copy, printing

**Enrichment**:
Facts about a Work that the search summary leaves out, such as its description and its Open Library rating, gathered after the results show. It belongs to the Work, never to one Edition. See also **Work**, **Catalog Record**.
_Avoid_: Metadata, details, extras

## Words that need a qualifier

**Link Preview**:
The card a messaging app shows for a shared book link: the Work's title, author and cover, read from a public page at `/share/<md5>` that holds only book facts. A person who opens the link is sent on to the signed-in book page; the app itself still needs a sign-in. See also **Work**, **Access Assertion**.
_Avoid_: Unfurl, OG card
