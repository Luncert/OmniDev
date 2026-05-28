/**
 * Error block detector — multi-language traceback / exception recognition.
 *
 * Returns a Set of line indices that belong to an error block, so the renderer
 * can apply a red background to those lines.
 *
 * Supported patterns:
 *   Python  – "Traceback (most recent call last):" / "  + Exception Group Traceback"
 *             indented "  File ..." / "  |   File ..." lines, final exception line
 *   Java    – "Exception in thread" / lines starting with "\tat " (tab+at)
 *             "Caused by:" chains
 *   Node.js – bare "Error: ..." or "TypeError: ..." followed by "    at " lines
 *   Generic – any line containing ERROR/CRITICAL/FATAL at log level, plus the
 *             immediately following indented block
 */

// ── Patterns ─────────────────────────────────────────────────────────────────

// Lines that START a traceback block
const BLOCK_START = [
  /^Traceback \(most recent call last\)/,                        // Python
  /^\s*[+|]\s+Exception Group Traceback/,                        // Python ExceptionGroup
  /^\s*[+|]\s+Traceback \(most recent call last\)/,              // Python nested ExceptionGroup
  /^Exception in thread /,                                        // Java
  /^[\w$.]+Exception[:\s]/,                                      // Java bare exception
  /^[\w$.]+Error[:\s]/,                                          // Java/Node Error
  /^(Caused by|Suppressed):/,                                    // Java chained
];

// Lines that are INSIDE a traceback block (continuation)
const BLOCK_CONTINUE = [
  /^\s{2,}File ".*",\s+line \d+/,                               // Python "  File ..." (4-space or 2-space)
  /^\s*[|+]\s+File ".*",\s+line \d+/,                           // Python ExceptionGroup "  |   File ..."
  /^\s*[|+]\s+\^\^+/,                                            // Python caret highlight
  /^\s*[|+]\s+\S/,                                              // Python ExceptionGroup other continuation
  /^\s*[|+]\s*$/,                                               // Python ExceptionGroup blank separator line
  /^\s*[+]\-+/,                                                 // Python ExceptionGroup "+-+----" separator
  /^\s{4,}/,                                                    // Any 4+ space indent inside a traceback
  /^\t+/,                                                       // Tab-indented lines (Java)
  /^\s+at /,                                                    // Java / Node "    at com.foo.Bar"
  /^\s+\.\.\. \d+ more/,                                        // Java "... N more"
  /^(Caused by|Suppressed):/,                                   // Java chained exceptions
];

// A line that definitively ENDS a block (only if nothing else matches)
// Python final exception line: "SomeError: message" at column 0 with no leading whitespace
const BLOCK_END_STANDALONE = /^[\w$.]+(?:Error|Exception|Warning)[:\s]/;

// ── State machine ─────────────────────────────────────────────────────────────

type BlockState = "idle" | "in_block" | "pending_end";

function isBlockStart(line: string): boolean {
  return BLOCK_START.some((re) => re.test(line));
}

function isBlockContinue(line: string): boolean {
  return BLOCK_CONTINUE.some((re) => re.test(line));
}

/**
 * Scan all lines and return a Set of indices that should be highlighted as error.
 * Called once per render on the full lines array.
 */
export function detectErrorLines(lines: string[]): Set<number> {
  const result = new Set<number>();
  let mode: BlockState = "idle";
  let pendingBlankIdx = -1; // index of a blank line we're holding back

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    switch (mode) {
      case "idle": {
        if (isBlockStart(line)) {
          mode = "in_block";
          pendingBlankIdx = -1;
          result.add(i);
        }
        break;
      }

      case "in_block": {
        if (line.trim() === "") {
          // Hold blank — only include if a continuation follows
          pendingBlankIdx = i;
          mode = "pending_end";
        } else if (isBlockContinue(line) || BLOCK_END_STANDALONE.test(line)) {
          result.add(i);
        } else if (isBlockStart(line)) {
          // New block starts immediately (e.g. chained Python exception)
          result.add(i);
        } else {
          mode = "idle";
          pendingBlankIdx = -1;
          if (isBlockStart(line)) {
            mode = "in_block";
            result.add(i);
          }
        }
        break;
      }

      case "pending_end": {
        if (isBlockContinue(line) || isBlockStart(line) || BLOCK_END_STANDALONE.test(line)) {
          // Continuation confirmed — flush the held blank
          if (pendingBlankIdx >= 0) {
            result.add(pendingBlankIdx);
            pendingBlankIdx = -1;
          }
          result.add(i);
          mode = "in_block";
        } else {
          // Blank was the real end — discard it, go idle
          pendingBlankIdx = -1;
          mode = "idle";
          if (isBlockStart(line)) {
            mode = "in_block";
            result.add(i);
          }
        }
        break;
      }
    }
  }

  return result;
}
