
interface Range {
  start: number;
  end: number;
}

/**
 * Scans content for code blocks (fenced, indented, inline) and returns their ranges.
 * This is a fast, custom implementation that approximates Markdown parsing.
 * It is faster than using `unified` but strictly less correct for edge cases (like nested blocks).
 */
export function scanCodeRegions(content: string): Range[] {
  const regions: Range[] = [];
  const len = content.length;
  let i = 0;

  // Track start of line index
  let lineStart = 0;
  let isStartOfLine = true;
  let prevLineWasEmpty = true; // Start of file counts as empty line context for indented blocks

  while (i < len) {
    // Check for start of line constructs (Fenced Code, Indented Code)
    if (isStartOfLine) {
      // Calculate indentation
      let j = i;
      let indentSpaces = 0;
      while (j < len && (content[j] === ' ' || content[j] === '\t')) {
        if (content[j] === '\t') {
          indentSpaces += 4; // Approx tab expansion
        } else {
          indentSpaces += 1;
        }
        j++;
      }

      // Check for Fenced Code Block
      // CommonMark: Opening fence must be indented less than 4 spaces.
      if (indentSpaces < 4 && j < len && (content[j] === '`' || content[j] === '~')) {
        const marker = content[j];
        let k = j + 1;
        while (k < len && content[k] === marker) {
          k++;
        }
        const markerLen = k - j;

        if (markerLen >= 3) {
          // Found start of fence
          const fenceStart = i; // Include indentation in the region

          // Skip rest of the opening line (info string)
          while (k < len && content[k] !== '\n') k++;
          if (k < len) k++; // Skip newline

          let closed = false;
          while (k < len) {
            // Check for closing fence at start of line
            const lineStartK = k;
            let m = k;
            while (m < len && (content[m] === ' ' || content[m] === '\t')) m++;

            // Closing fence must be indented less than 4 spaces
            let closingIndent = m - lineStartK; // Rough count

            if (closingIndent < 4 && m < len && content[m] === marker) {
               let n = m + 1;
               while (n < len && content[n] === marker) n++;
               const closeMarkerLen = n - m;

               if (closeMarkerLen >= markerLen) {
                   // Check if rest of line is empty (allowed: whitespace)
                   let p = n;
                   while (p < len && (content[p] === ' ' || content[p] === '\t')) p++;
                   if (p === len || content[p] === '\n') {
                       // Found closing fence
                       // unified behavior: excludes the newline after the closing fence
                       regions.push({ start: fenceStart, end: p });

                       i = p;
                       closed = true;
                       break;
                   }
               }
            }

            // Move to next line
            while (k < len && content[k] !== '\n') k++;
            if (k < len) k++;
          }

          if (!closed) {
              // Unclosed fence goes to end of file
              regions.push({ start: fenceStart, end: len });
              return regions;
          }

          // Fence handled, continue to next iteration
          prevLineWasEmpty = false;
          continue;
        }
      }

      // Check for Indented Code Block
      // Must be preceded by blank line (or start of file)
      // Indent >= 4 spaces

      if (indentSpaces >= 4 && prevLineWasEmpty) {
          // Found start of indented block
          const blockStart = i;
          let k = i;
          let lastNonEmptyIndex = k;

          while (k < len) {
              // Check indentation of current line
              let m = k;
              let currentLineIndent = 0;
              let isBlank = true;

              // Calculate indent for this line
              while (m < len && (content[m] === ' ' || content[m] === '\t') && content[m] !== '\n') {
                  if (content[m] === '\t') currentLineIndent += 4;
                  else currentLineIndent += 1;
                  m++;
              }

              if (m < len && content[m] !== '\n') isBlank = false;

              if (isBlank) {
                   // Blank line inside indented block is fine
                   // Move to next line
                   while (k < len && content[k] !== '\n') k++;
                   if (k < len) k++;
                   continue;
              }

              // Non-blank line
              if (currentLineIndent >= 4) {
                  // Still in indented block
                  while (k < len && content[k] !== '\n') k++;
                  lastNonEmptyIndex = k; // Exclude newline
                  if (k < len) k++;
              } else {
                  // End of indented block
                  break;
              }
          }

          regions.push({ start: blockStart, end: lastNonEmptyIndex });
          i = lastNonEmptyIndex;
          prevLineWasEmpty = false;
          continue;
      }
    }

    // Check for Inline Code (backticks)
    if (content[i] === '`') {
      const startTick = i;
      let j = i + 1;
      while (j < len && content[j] === '`') j++;
      const tickCount = j - i;

      // Search for matching closing ticks
      let k = j;
      while (k < len) {
        if (content[k] === '`') {
           // Check count
           let m = k + 1;
           while (m < len && content[m] === '`') m++;
           const closeCount = m - k;

           if (closeCount === tickCount) {
               // Found match
               regions.push({ start: startTick, end: m });

               // Advance index to end of closing ticks.
               // Subtract 1 because the main loop increments i.
               i = m - 1;
               isStartOfLine = false;
               break;
           }
           k = m;
        } else {
            k++;
        }
      }

      if (k >= len) {
          // Unclosed inline code
          i = j - 1; // Continue from after opening ticks
          isStartOfLine = false;
      }
    }

    // Update state for next char
    if (content[i] === '\n') {
       // Check if line was empty (for next iteration indented block check)
       let allWhitespace = true;
       for (let p = lineStart; p < i; p++) {
           if (content[p] !== ' ' && content[p] !== '\t' && content[p] !== '\r') {
               allWhitespace = false;
               break;
           }
       }
       prevLineWasEmpty = allWhitespace;

       isStartOfLine = true;
       lineStart = i + 1;
    } else {
       isStartOfLine = false;
    }

    i++;
  }

  return regions;
}
