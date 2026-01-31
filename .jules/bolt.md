## 2024-05-23 - [Optimizing loadGitignore with Caching]
**Learning:** In CLI tools that traverse directory trees frequently (like glob expansion), redundant file I/O for `.gitignore` files can be a significant bottleneck, especially when multiple globs share the same base directories. Caching file contents or existence checks can provide massive speedups (observed 3.7x).
**Action:** When implementing recursive directory walkers or file scanners, always consider caching metadata or file contents if the same paths are visited multiple times within a single execution.

## 2024-05-23 - [Optimizing Binary File Detection with Single Read]
**Learning:** For small files (which constitute the majority of source code), reading the file twice (once to check for binary content via `slice()` and once to get text content via `text()`) is inefficient. Reading the entire file into a buffer once, checking for null bytes, and then decoding it to text reduces I/O operations by half for these files.
**Action:** Use `readTextOrBinary` pattern to optimize file reading when binary detection is required, especially in loops processing many small files.

## 2024-05-24 - [Optimizing Regex Scans with Combined Patterns]
**Learning:** Scanning a large string multiple times with different regexes (O(K*N)) is significantly slower than a single pass with a combined regex (O(N)), especially when paired with a monotonic pointer for auxiliary checks (like safe ranges) which reduces lookups from O(M*log(R)) to amortized O(M).
**Action:** When parsing complex text formats with multiple token types, combine regex patterns into a single `|` alternated pattern and use capture group indices to dispatch logic in a single linear scan.
