/**
 * Virtual window for log rendering.
 *
 * INVARIANT — every rendered row must be exactly ROW_HEIGHT pixels tall.
 * The entire virtual scrolling model (pad heights, window math) depends on
 * this being true. Violating it causes scroll position drift, jump-to-bottom
 * overshooting, and visible content gaps.
 *
 * To preserve the invariant:
 *  - CSS: `.log-renderer` must have `line-height: 18px` and `padding-top: 0;
 *    padding-bottom: 0`. No vertical padding/margin/border on `.log-line`.
 *  - `.log-separator` height must equal ROW_HEIGHT (see SEPARATOR_HEIGHT).
 *  - Never use `line-height: 1.x` (relative) — it makes actual px depend on
 *    font-size and will drift from ROW_HEIGHT whenever font-size changes.
 *  - If ROW_HEIGHT is changed, update `line-height` in App.css to match.
 *
 * BOTTOM PAD IS ALWAYS ZERO.
 * Using a bottomPadHeight causes scrollHeight to jump whenever the virtual
 * window moves, which triggers spurious scroll events and scroll-position
 * feedback loops (user scrolls up → bottomPad grows → scrollHeight grows →
 * browser fires another scroll event → atBottom check misfires → bounce).
 *
 * Instead, we always render from startIdx to lineCount (end of array), so
 * the real DOM content acts as the bottom anchor. Only topPadHeight is used
 * to push the rendered block to the correct vertical position.
 */
export const ROW_HEIGHT = 18;
export const OVERSCAN = 20;
export const SEPARATOR_HEIGHT = ROW_HEIGHT; // must equal ROW_HEIGHT

export interface WindowInput {
  scrollTop: number;
  clientHeight: number;
  lineCount: number;
}

export interface WindowResult {
  startIdx: number;
  endIdx: number;
  topPadHeight: number;
  bottomPadHeight: number;
}

export function computeWindow({ scrollTop, clientHeight: _clientHeight, lineCount }: WindowInput): WindowResult {
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  // Always render to the end — bottomPadHeight is always 0 to avoid
  // scrollHeight jumps that cause spurious scroll events and bounce.
  const endIdx = lineCount;
  return {
    startIdx,
    endIdx,
    topPadHeight: startIdx * ROW_HEIGHT,
    bottomPadHeight: 0,
  };
}
