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

**Catalog Source**:
An external bibliographic API queried during a Catalog Search (such as Internet Archive, Open Library, Gutendex, Crossref, or OpenAlex). See also **Catalog Search**, **Catalog Work**.
_Avoid_: Provider, scraper

**Catalog Search**:
A stateless metasearch across selected Catalog Sources that normalizes, links, ranks, and enriches bibliographic hits into Catalog Works. See also **Catalog Source**, **Catalog Work**.
_Avoid_: Federated lookup

**Catalog Work**:
A deduplicated bibliographic work returned by a Catalog Search, combining metadata, cross-source identifiers, and any resolved Manifestations. See also **Catalog Search**, **Manifestation**.
_Avoid_: Hit, item

**Manifestation**:
A concrete downloadable file format (such as PDF or EPUB) attached to a Catalog Work, carrying a verified Record Digest. Part of a **Catalog Work**. See also **Record Digest**.
_Avoid_: Format copy, attachment

**Archive Identifier**:
The unique item identifier in Internet Archive used to fetch file metadata and enrich a Catalog Work with Manifestations. See also **Catalog Work**, **Manifestation**.
_Avoid_: Slug, ia-key

**Search Query**:
A non-empty free-text query string supplied by the caller to run a Catalog Search. Part of a **Catalog Search**.
_Avoid_: Prompt, keyword

**Search Limit**:
A bounded positive integer capping per-source hits and metadata enrichments in a Catalog Search. Part of a **Catalog Search**.
_Avoid_: Page size, top-k

## Words that need a qualifier
