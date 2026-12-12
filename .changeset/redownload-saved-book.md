---
"the-world-library": patch
---

download_library_file now returns the saved file, with already_saved: true and a fresh signed file_url, when out already holds a file with the requested MD5. It no longer refuses that case, and it uses no fast-download quota. A file with different bytes is still refused unless overwrite is true.
