/**
 * Variable-height virtual window for log rendering.
 *
 * INVARIANT — every logical line (lines[i]) maps to one .log-line element. That
 * element may wrap into multiple visual rows (N × ROW_HEIGHT px each) when the
 * text is wider than the container. The total height of lines[i] is therefore
 * a multiple of ROW_HEIGHT but may be > ROW_HEIGHT.
 *
 * rowHeights[i]  = actual measured pixel height of lines[i]; defaults to
 *                  ROW_HEIGHT until ResizeObserver reports the real value.
 * rowOffsets[i]  = cumulative sum of rowHeights[0..i-1]; offsets[0] = 0.
 *                  offsets[lineCount] = estimated total scrollable height.
 *
 * topPadHeight = offsets[startIdx]  (not startIdx × ROW_HEIGHT)
 * bottomPadHeight is always 0 — we render from startIdx to lineCount so the
 * real DOM content acts as the bottom anchor (avoids scrollHeight jumps that
 * cause spurious scroll events and bounce).
 *
 * CSS must keep `line-height: 18px` on .log-renderer so each visual line row
 * is exactly ROW_HEIGHT. White-space: pre-wrap wrapping is required — horizontal
 * scrolling is not permitted.
 */
export const ROW_HEIGHT = 18;
export const OVERSCAN = 20;
export const OVERSCAN_PX = OVERSCAN * ROW_HEIGHT; // = 360
export const SEPARATOR_HEIGHT = ROW_HEIGHT; // must equal ROW_HEIGHT

export interface VarWindowInput {
  scrollTop: number;
  clientHeight: number;
  lineCount: number;
  offsets: number[]; // length lineCount+1; offsets[lineCount] = total height estimate
}

export interface WindowResult {
  startIdx: number;
  endIdx: number;
  topPadHeight: number;
  bottomPadHeight: number;
}

/**
 * Binary search: returns the largest index i where offsets[i] <= targetPx.
 * offsets must be monotonically non-decreasing (guaranteed by construction).
 */
export function binarySearchOffset(offsets: number[], targetPx: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= targetPx) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function computeVarWindow({ scrollTop, clientHeight, lineCount, offsets }: VarWindowInput): WindowResult {
  const startIdx = Math.max(0, binarySearchOffset(offsets, Math.max(0, scrollTop - OVERSCAN_PX)));
  const endIdx = Math.min(lineCount, binarySearchOffset(offsets, scrollTop + clientHeight + OVERSCAN_PX) + 1);
  const bottomPadHeight = offsets[lineCount] - offsets[endIdx];
  return {
    startIdx,
    endIdx,
    topPadHeight: offsets[startIdx],
    bottomPadHeight,
  };
}
