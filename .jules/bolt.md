## 2024-05-23 - [Optimizing loadGitignore with Caching]
**Learning:** In CLI tools that traverse directory trees frequently (like glob expansion), redundant file I/O for `.gitignore` files can be a significant bottleneck, especially when multiple globs share the same base directories. Caching file contents or existence checks can provide massive speedups (observed 3.7x).
**Action:** When implementing recursive directory walkers or file scanners, always consider caching metadata or file contents if the same paths are visited multiple times within a single execution.

## 2024-05-23 - [Optimizing Binary File Detection with Single Read]
**Learning:** For small files (which constitute the majority of source code), reading the file twice (once to check for binary content via `slice()` and once to get text content via `text()`) is inefficient. Reading the entire file into a buffer once, checking for null bytes, and then decoding it to text reduces I/O operations by half for these files.
**Action:** Use `readTextOrBinary` pattern to optimize file reading when binary detection is required, especially in loops processing many small files.

## 2024-05-24 - [Unified Processor Instantiation Overhead]
**Learning:** `unified()` processor instantiation (e.g. `unified().use(remarkParse)`) is surprisingly expensive (~70ms overhead observed in benchmarks). Creating a new instance for every file parsing operation creates a significant bottleneck.
**Action:** Always instantiate `unified` processors at the module level (Singleton pattern) and reuse them, as they are stateless for parsing.

## 2024-05-24 - [Optimizing Range Lookups with Binary Search]
**Learning:** When validating if an index falls within a set of safe ranges (e.g., outside code blocks), a linear scan O(N) becomes a bottleneck for files with many code blocks. Since the ranges are naturally sorted by document order, Binary Search O(log N) provides a robust scaling improvement.
**Action:** Use Binary Search for checking inclusion in sorted, disjoint intervals.
