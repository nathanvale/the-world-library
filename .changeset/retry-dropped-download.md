---
"the-world-library": patch
---

`download` (and the `download_library_file` MCP tool) now retries once when the library host or the download server drops or times out the connection, then verifies the file as before. A digest mismatch, an upstream refusal or a cancelled request is never retried.
