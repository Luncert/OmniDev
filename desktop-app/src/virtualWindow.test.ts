import { describe, it, expect } from "vitest";
import { computeWindow, ROW_HEIGHT, OVERSCAN, SEPARATOR_HEIGHT } from "./virtualWindow";

describe("computeWindow", () => {
  const viewportH = 180; // 10 rows worth of pixels

  it("starts at 0 when scrolled to top", () => {
    const { startIdx } = computeWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 100 });
    expect(startIdx).toBe(0);
  });

  it("does not go below 0 with overscan at top", () => {
    const { startIdx } = computeWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 100 });
    expect(startIdx).toBeGreaterThanOrEqual(0);
  });

  it("endIdx is always lineCount", () => {
    expect(computeWindow({ scrollTop: 0, clientHeight: 1000, lineCount: 5 }).endIdx).toBe(5);
    expect(computeWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 10 }).endIdx).toBe(10);
    expect(computeWindow({ scrollTop: 50 * ROW_HEIGHT, clientHeight: viewportH, lineCount: 200 }).endIdx).toBe(200);
  });

  it("bottomPadHeight is always 0", () => {
    expect(computeWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 100 }).bottomPadHeight).toBe(0);
    expect(computeWindow({ scrollTop: 50 * ROW_HEIGHT, clientHeight: viewportH, lineCount: 200 }).bottomPadHeight).toBe(0);
    expect(computeWindow({ scrollTop: 0, clientHeight: 9999, lineCount: 3 }).bottomPadHeight).toBe(0);
  });

  it("includes overscan rows above visible area", () => {
    const scrollTop = 10 * ROW_HEIGHT;
    const { startIdx } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount: 200 });
    expect(startIdx).toBe(Math.max(0, 10 - OVERSCAN));
  });

  it("returns correct startIdx when scrolled to middle of large list", () => {
    const lineCount = 10000;
    const scrollTop = 5000 * ROW_HEIGHT;
    const { startIdx } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount });
    expect(startIdx).toBe(5000 - OVERSCAN);
  });

  it("topPadHeight equals startIdx * ROW_HEIGHT", () => {
    const scrollTop = 50 * ROW_HEIGHT;
    const { startIdx, topPadHeight } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount: 200 });
    expect(topPadHeight).toBe(startIdx * ROW_HEIGHT);
  });

  it("exports ROW_HEIGHT = 18", () => {
    expect(ROW_HEIGHT).toBe(18);
  });

  it("exports SEPARATOR_HEIGHT = 18 (must equal ROW_HEIGHT to prevent drift)", () => {
    expect(SEPARATOR_HEIGHT).toBe(ROW_HEIGHT);
  });
});
