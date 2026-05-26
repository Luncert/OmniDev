export const ROW_HEIGHT = 18;
export const OVERSCAN = 20;
export const SEPARATOR_HEIGHT = ROW_HEIGHT; // must equal ROW_HEIGHT to prevent virtual window drift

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
