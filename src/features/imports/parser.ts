/**
 * Phase 1: Pure Parser
 *
 * Scans content and returns a list of ImportActions.
 * This is a pure function with no I/O - uses a markdown AST parser
 * that properly ignores imports inside code blocks.
 */

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';
import type { Root } from 'mdast';
import type {
  ImportAction,
  FileImportAction,
  GlobImportAction,
  UrlImportAction,
  CommandImportAction,
  SymbolImportAction,
  ExecutableCodeFenceAction,
} from './imports-types';

/**
 * Range type for code regions and safe ranges
 */
interface Range {
  start: number;
  end: number;
}

/**
 * Inverts code regions to get safe ranges.
 * Given regions where code exists, returns regions where code doesn't exist.
 */
function invertRanges(codeRegions: Range[], contentLength: number): Range[] {
  const safeRanges: Range[] = [];
  let current = 0;

  for (const region of codeRegions) {
    if (current < region.start) {
      safeRanges.push({ start: current, end: region.start });
    }
    current = region.end;
  }

  if (current < contentLength) {
    safeRanges.push({ start: current, end: contentLength });
  }

  return safeRanges;
}

/**
 * Uses a markdown AST parser to find code blocks (fenced and inline),
 * then returns the "safe" ranges where imports can be parsed.
 *
 * Returns an array of "safe" ranges where imports can be parsed.
 * Exported for unit testing.
 */
export function findSafeRanges(content: string): Range[] {
  if (content.length === 0) {
    return [];
  }

  // OPTIMIZATION: Fast path for content without code blocks
  // If there are no backticks, tildes, or indented blocks, the whole content is safe.
  // This avoids the expensive unified() parser for the majority of files.
  //
  // Indented code blocks start with 4 spaces or a tab at the beginning of a line.
  // We use a regex to check for this.
  const hasBackticks = content.includes('`');
  const hasTildes = content.includes('~');

  if (!hasBackticks && !hasTildes) {
    // Check for indented code blocks (4 spaces or tab at start of line)
    // We use a multiline regex. This is faster than parsing AST.
    const hasIndentedBlock = /^(\t| {4})/m.test(content);

    // Also check for potential nested code blocks in lists or blockquotes
    // If the content has list markers or blockquotes, we fall back to full parsing
    // to be safe, as they might contain indented code blocks.
    const hasPotentialNestedBlocks = /^[ \t]*([*+-]|\d+\.|>)/m.test(content);

    if (!hasIndentedBlock && !hasPotentialNestedBlocks) {
      return [{ start: 0, end: content.length }];
    }
  }

  const processor = unified().use(remarkParse);
  const ast = processor.parse(content) as Root;

  // Collect all code regions (fenced + inline)
  const codeRegions: Range[] = [];

  // Find fenced/indented code blocks
  visit(ast, 'code', (node) => {
    if (node.position?.start.offset !== undefined &&
        node.position?.end.offset !== undefined) {
      codeRegions.push({
        start: node.position.start.offset,
        end: node.position.end.offset,
      });
    }
  });

  // Find inline code spans
  visit(ast, 'inlineCode', (node) => {
    if (node.position?.start.offset !== undefined &&
        node.position?.end.offset !== undefined) {
      codeRegions.push({
        start: node.position.start.offset,
        end: node.position.end.offset,
      });
    }
  });

  // Sort by start position (important for invertRanges)
  codeRegions.sort((a, b) => a.start - b.start);

  // Invert to get safe ranges
  return invertRanges(codeRegions, content.length);
}

/**
 * Check if an index falls within any of the safe ranges
 * Optimized with monotonic pointer
 */
function isInSafeRange(index: number, safeRanges: Range[], rangePointer: { current: number }): boolean {
  // safeRanges are sorted by start
  // We can advance rangePointer.current to skip ranges that end before or at index
  // (Range is exclusive at the end, so if index == end, it's not in range)
  while (rangePointer.current < safeRanges.length && safeRanges[rangePointer.current]!.end <= index) {
    rangePointer.current++;
  }

  // Check if current range covers index
  if (rangePointer.current < safeRanges.length) {
    const range = safeRanges[rangePointer.current]!;
    // We already know index < range.end from the loop (or it's the first time and we check)
    // But we still need to check index >= range.start because there might be gaps (unsafe blocks)
    if (index >= range.start && index < range.end) {
      return true;
    }
  }

  return false;
}

/**
 * Combined pattern to match all import types in a single pass.
 * This significantly improves performance by avoiding multiple scans of the content.
 *
 * Groups:
 * 1. File Import Full: (@(~?[./][^\s]+))
 * 2. File Path: (~?[./][^\s]+)
 *
 * 3. URL Import Full: (@(https?:\/\/[^\s]+))
 * 4. URL Path: (https?:\/\/[^\s]+)
 *
 * 5. Command Import Full: (!(`+)([\s\S]+?)\6)
 * 6. Command Delimiter: (`+)
 * 7. Command Content: ([\s\S]+?)
 *
 * 8. Executable Fence Full: ((`{3,})(.*?)\n(#![^\n]+)\n([\s\S]*?)\9)
 * 9. Fence Delimiter: (`{3,})
 * 10. Fence Info: (.*?)
 * 11. Fence Shebang: (#![^\n]+)
 * 12. Fence Code: ([\s\S]*?)
 */
const COMBINED_PATTERN = new RegExp(
  [
    // Group 1-2: File imports (glob, line ranges, symbols)
    '(@(~?[./][^\\s]+))',

    // Group 3-4: URL imports
    '(@(https?:\\/\\/[^\\s]+))',

    // Group 5-7: Command inlines
    // Backref \6 matches group 6 (delimiter)
    '(!(`+)([\\s\\S]+?)\\6)',

    // Group 8-12: Executable code fences
    // Backref \9 matches group 9 (delimiter)
    '((`{3,})(.*?)\\n(#![^\\n]+)\\n([\\s\\S]*?)\\9)',
  ].join('|'),
  'g'
);

/**
 * Check if a path contains glob characters
 */
export function isGlobPattern(path: string): boolean {
  return path.includes('*') || path.includes('?') || path.includes('[');
}

/**
 * Parse import path for line range syntax: @./file.ts:10-50
 */
export function parseLineRange(path: string): { path: string; start?: number; end?: number } {
  const match = path.match(/^(.+):(\d+)-(\d+)$/);
  if (match && match[1] && match[2] && match[3]) {
    return {
      path: match[1],
      start: parseInt(match[2], 10),
      end: parseInt(match[3], 10),
    };
  }
  return { path };
}

/**
 * Parse import path for symbol extraction: @./file.ts#SymbolName
 */
export function parseSymbolExtraction(path: string): { path: string; symbol?: string } {
  const match = path.match(/^(.+)#([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
  if (match && match[1] && match[2]) {
    return {
      path: match[1],
      symbol: match[2],
    };
  }
  return { path };
}

/**
 * Parse a single file import path into the appropriate action type
 */
function parseFileImportPath(
  fullMatch: string,
  path: string,
  index: number
): FileImportAction | GlobImportAction | SymbolImportAction {
  // Check for glob pattern first
  if (isGlobPattern(path)) {
    return {
      type: 'glob',
      pattern: path,
      original: fullMatch,
      index,
    };
  }

  // Check for symbol extraction syntax
  const symbolParsed = parseSymbolExtraction(path);
  if (symbolParsed.symbol) {
    return {
      type: 'symbol',
      path: symbolParsed.path,
      symbol: symbolParsed.symbol,
      original: fullMatch,
      index,
    };
  }

  // Check for line range syntax
  const rangeParsed = parseLineRange(path);
  if (rangeParsed.start !== undefined && rangeParsed.end !== undefined) {
    return {
      type: 'file',
      path: rangeParsed.path,
      lineRange: { start: rangeParsed.start, end: rangeParsed.end },
      original: fullMatch,
      index,
    };
  }

  // Regular file import
  return {
    type: 'file',
    path,
    original: fullMatch,
    index,
  };
}

/**
 * Parse all imports from content
 *
 * This is a pure function that scans the content and returns all found imports.
 * It does NOT perform any I/O operations.
 *
 * Uses a context-aware scanner to ignore imports inside:
 * - Fenced code blocks (``` or ~~~)
 * - Inline code spans (`)
 *
 * @param content - The content to scan for imports
 * @returns Array of ImportActions, sorted by index (position in string)
 */
export function parseImports(content: string): ImportAction[] {
  const actions: ImportAction[] = [];

  // Find safe ranges where imports should be parsed (outside code blocks)
  const safeRanges = findSafeRanges(content);

  // Identify starts of unsafe blocks (gaps between safe ranges)
  // These are the only valid positions for executable code fences.
  // This prevents execution of fences nested inside documentation blocks.
  const unsafeStarts = new Set<number>();
  if (safeRanges.length > 0) {
    if (safeRanges[0]!.start > 0) unsafeStarts.add(0);
    for (const range of safeRanges) {
      if (range.end < content.length) {
        unsafeStarts.add(range.end);
      }
    }
  } else if (content.length > 0) {
    // If content exists but no safe ranges, the whole thing is unsafe (a code block)
    unsafeStarts.add(0);
  }

  const rangePointer = { current: 0 };
  COMBINED_PATTERN.lastIndex = 0;
  let match;

  while ((match = COMBINED_PATTERN.exec(content)) !== null) {
    const index = match.index;
    const fullMatch = match[0];

    // File Import: Groups 1-2
    if (match[1] && match[2]) {
      if (isInSafeRange(index, safeRanges, rangePointer)) {
        actions.push(parseFileImportPath(fullMatch, match[2], index));
      }
    }
    // URL Import: Groups 3-4
    else if (match[3] && match[4]) {
      if (isInSafeRange(index, safeRanges, rangePointer)) {
        actions.push({
          type: 'url',
          url: match[4],
          original: fullMatch,
          index,
        });
      }
    }
    // Command Import: Groups 5-7
    // Group 6 is delimiter, 7 is content
    else if (match[5] && match[7]) {
      if (isInSafeRange(index, safeRanges, rangePointer)) {
        actions.push({
          type: 'command',
          command: match[7],
          original: fullMatch,
          index,
        });
      }
    }
    // Executable Fence: Groups 8-12
    // Group 9: Delim, 10: Info, 11: Shebang, 12: Code
    else if (match[8] && match[11] && match[12] !== undefined) {
      if (unsafeStarts.has(index)) {
        const infoString = match[10];
        const shebang = match[11];
        const code = match[12];
        const language = (infoString ?? '').trim().split(/\s+/)[0] ?? ''; // Extract first word as language

        actions.push({
          type: 'executable_code_fence',
          language: language || 'txt',
          shebang,
          code: code.trim(),
          original: fullMatch,
          index,
        });
      }
    }
  }

  // Actions are already sorted by index because the regex scan is linear
  return actions;
}

/**
 * Check if content contains any imports
 *
 * Uses context-aware scanning to ignore imports inside code blocks.
 *
 * @param content - The content to check
 * @returns true if any imports are found outside of code blocks
 */
export function hasImportsInContent(content: string): boolean {
  // Use parseImports which is already context-aware
  return parseImports(content).length > 0;
}
