import { describe, it, expect } from "vitest";
import {
  binarySearchOffset,
  computeVarWindow,
  ROW_HEIGHT,
  OVERSCAN,
  OVERSCAN_PX,
  SEPARATOR_HEIGHT,
} from "./virtualWindow";

// Build uniform-height offsets for N lines
function uniformOffsets(n: number): number[] {
  const o = new Array(n + 1);
  o[0] = 0;
  for (let i = 0; i < n; i++) o[i + 1] = o[i] + ROW_HEIGHT;
  return o;
}

describe("binarySearchOffset", () => {
  it("single-element array [0] always returns 0", () => {
    expect(binarySearchOffset([0], 0)).toBe(0);
    expect(binarySearchOffset([0], 999)).toBe(0);
  });

  it("uniform offsets — exact boundaries", () => {
    const o = uniformOffsets(4); // [0, 18, 36, 54, 72]
    expect(binarySearchOffset(o, 0)).toBe(0);
    expect(binarySearchOffset(o, 18)).toBe(1);
    expect(binarySearchOffset(o, 36)).toBe(2);
    expect(binarySearchOffset(o, 54)).toBe(3);
    expect(binarySearchOffset(o, 72)).toBe(4);
  });

  it("uniform offsets — between boundaries", () => {
    const o = uniformOffsets(4);
    expect(binarySearchOffset(o, 1)).toBe(0);
    expect(binarySearchOffset(o, 17)).toBe(0);
    expect(binarySearchOffset(o, 19)).toBe(1);
    expect(binarySearchOffset(o, 35)).toBe(1);
    expect(binarySearchOffset(o, 53)).toBe(2);
    expect(binarySearchOffset(o, 71)).toBe(3);
  });

  it("variable heights — row 0 is double-height (36px)", () => {
    // offsets: [0, 36, 54, 72]
    const o = [0, 36, 54, 72];
    expect(binarySearchOffset(o, 0)).toBe(0);
    expect(binarySearchOffset(o, 1)).toBe(0);
    expect(binarySearchOffset(o, 35)).toBe(0); // still in row 0
    expect(binarySearchOffset(o, 36)).toBe(1); // boundary of row 1
    expect(binarySearchOffset(o, 37)).toBe(1);
    expect(binarySearchOffset(o, 53)).toBe(1);
    expect(binarySearchOffset(o, 54)).toBe(2);
  });

  it("negative targetPx clamped to index 0", () => {
    const o = uniformOffsets(5);
    expect(binarySearchOffset(o, -100)).toBe(0);
  });
});

describe("computeVarWindow", () => {
  const viewportH = 180; // 10 rows

  it("startIdx is 0 when scrolled to top", () => {
    const offsets = uniformOffsets(100);
    const { startIdx } = computeVarWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 100, offsets });
    expect(startIdx).toBe(0);
  });

  it("startIdx never goes below 0", () => {
    const offsets = uniformOffsets(100);
    const { startIdx } = computeVarWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 100, offsets });
    expect(startIdx).toBeGreaterThanOrEqual(0);
  });

  it("endIdx is within lineCount and covers at least the viewport", () => {
    const o5 = uniformOffsets(5);
    expect(computeVarWindow({ scrollTop: 0, clientHeight: 1000, lineCount: 5, offsets: o5 }).endIdx).toBe(5);
    const o10 = uniformOffsets(10);
    expect(computeVarWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 10, offsets: o10 }).endIdx).toBe(10);
    // With viewport 180px and overscan 360px, endIdx covers viewport+overscan
    const o200 = uniformOffsets(200);
    const { endIdx } = computeVarWindow({ scrollTop: 50 * ROW_HEIGHT, clientHeight: viewportH, lineCount: 200, offsets: o200 });
    expect(endIdx).toBeGreaterThanOrEqual(Math.ceil((50 * ROW_HEIGHT + viewportH) / ROW_HEIGHT));
    expect(endIdx).toBeLessThanOrEqual(200);
  });

  it("bottomPadHeight + topPadHeight + rendered height = total content height", () => {
    const lineCount = 100;
    const offsets = uniformOffsets(lineCount);
    const { startIdx, endIdx, topPadHeight, bottomPadHeight } = computeVarWindow({
      scrollTop: 50 * ROW_HEIGHT,
      clientHeight: viewportH,
      lineCount,
      offsets,
    });
    const renderedHeight = (endIdx - startIdx) * ROW_HEIGHT;
    expect(topPadHeight + renderedHeight + bottomPadHeight).toBe(offsets[lineCount]);
  });

  it("bottomPadHeight is 0 when viewport covers entire content", () => {
    const offsets = uniformOffsets(3);
    expect(computeVarWindow({ scrollTop: 0, clientHeight: 9999, lineCount: 3, offsets }).bottomPadHeight).toBe(0);
  });

  it("topPadHeight equals offsets[startIdx]", () => {
    const offsets = uniformOffsets(200);
    const scrollTop = 50 * ROW_HEIGHT;
    const { startIdx, topPadHeight } = computeVarWindow({ scrollTop, clientHeight: viewportH, lineCount: 200, offsets });
    expect(topPadHeight).toBe(offsets[startIdx]);
  });

  it("with uniform heights matches old fixed-height behaviour", () => {
    const lineCount = 200;
    const scrollTop = 50 * ROW_HEIGHT;
    const offsets = uniformOffsets(lineCount);
    const { startIdx, topPadHeight } = computeVarWindow({ scrollTop, clientHeight: viewportH, lineCount, offsets });
    const expectedStart = Math.max(0, 50 - OVERSCAN);
    expect(startIdx).toBe(expectedStart);
    expect(topPadHeight).toBe(expectedStart * ROW_HEIGHT);
  });

  it("applies overscan above visible area", () => {
    const scrollTop = 10 * ROW_HEIGHT;
    const offsets = uniformOffsets(200);
    const { startIdx } = computeVarWindow({ scrollTop, clientHeight: viewportH, lineCount: 200, offsets });
    expect(startIdx).toBe(Math.max(0, 10 - OVERSCAN));
  });

  it("variable heights — long line at index 5 shifts offsets correctly", () => {
    // lines 0-4: 18px each; line 5: 54px (3 wrapped rows); lines 6+: 18px each
    const heights = new Array(100).fill(ROW_HEIGHT);
    heights[5] = 54;
    const offsets = new Array(101);
    offsets[0] = 0;
    for (let i = 0; i < 100; i++) offsets[i + 1] = offsets[i] + heights[i];
    // offsets[5] = 5*18 = 90; offsets[6] = 90+54 = 144
    expect(offsets[5]).toBe(90);
    expect(offsets[6]).toBe(144);
    // scrollTop=90 → startIdx lands at or before 5 (accounting for overscan)
    const { startIdx, topPadHeight } = computeVarWindow({ scrollTop: 90, clientHeight: viewportH, lineCount: 100, offsets });
    expect(topPadHeight).toBe(offsets[startIdx]);
    expect(startIdx).toBe(0); // OVERSCAN_PX=360 pulls start all the way to 0
  });

  it("exports ROW_HEIGHT = 18", () => {
    expect(ROW_HEIGHT).toBe(18);
  });

  it("exports SEPARATOR_HEIGHT = ROW_HEIGHT", () => {
    expect(SEPARATOR_HEIGHT).toBe(ROW_HEIGHT);
  });

  it("exports OVERSCAN_PX = OVERSCAN * ROW_HEIGHT", () => {
    expect(OVERSCAN_PX).toBe(OVERSCAN * ROW_HEIGHT);
  });
});
