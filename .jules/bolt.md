## 2024-05-23 - [Optimizing loadGitignore with Caching]
**Learning:** In CLI tools that traverse directory trees frequently (like glob expansion), redundant file I/O for `.gitignore` files can be a significant bottleneck, especially when multiple globs share the same base directories. Caching file contents or existence checks can provide massive speedups (observed 3.7x).
**Action:** When implementing recursive directory walkers or file scanners, always consider caching metadata or file contents if the same paths are visited multiple times within a single execution.

## 2024-05-23 - [Optimizing Binary File Detection with Single Read]
**Learning:** For small files (which constitute the majority of source code), reading the file twice (once to check for binary content via `slice()` and once to get text content via `text()`) is inefficient. Reading the entire file into a buffer once, checking for null bytes, and then decoding it to text reduces I/O operations by half for these files.
**Action:** Use `readTextOrBinary` pattern to optimize file reading when binary detection is required, especially in loops processing many small files.

## 2026-02-03 - [Optimizing Regex Scanning with Combined Patterns and Monotonic Pointers]
**Learning:** Consolidating multiple regex scans (File, URL, Command) into a single combined regex using alternation (`|`) reduced full-string passes from 3 to 1, yielding a ~12% performance improvement on large mixed content. Furthermore, replacing an O(N) range check loop with an amortized O(1) monotonic pointer (leveraging sorted range data) eliminated a potential O(N*M) bottleneck.
**Action:** Combine compatible regex patterns into a single pass where possible, using capture groups to distinguish matches. For sequential processing of sorted ranges (like code blocks), use a monotonic pointer instead of repeated linear searches.
