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

export function computeWindow({ scrollTop, clientHeight, lineCount }: WindowInput): WindowResult {
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = Math.min(lineCount, Math.ceil((scrollTop + clientHeight) / ROW_HEIGHT) + OVERSCAN);
  return {
    startIdx,
    endIdx,
    topPadHeight: startIdx * ROW_HEIGHT,
    bottomPadHeight: Math.max(0, (lineCount - endIdx) * ROW_HEIGHT),
  };
}
