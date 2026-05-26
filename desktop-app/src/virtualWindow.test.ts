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

  it("ends at lineCount when content is shorter than viewport", () => {
    const { endIdx } = computeWindow({ scrollTop: 0, clientHeight: 1000, lineCount: 5 });
    expect(endIdx).toBe(5);
  });

  it("does not exceed lineCount with overscan at bottom", () => {
    const { endIdx } = computeWindow({ scrollTop: 0, clientHeight: viewportH, lineCount: 10 });
    expect(endIdx).toBeLessThanOrEqual(10);
  });

  it("includes overscan rows above visible area", () => {
    // scrolled 10 rows down: visible starts at row 10
    // with OVERSCAN rows above, startIdx should be max(0, 10 - OVERSCAN)
    const scrollTop = 10 * ROW_HEIGHT;
    const { startIdx } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount: 200 });
    expect(startIdx).toBe(Math.max(0, 10 - OVERSCAN));
  });

  it("includes overscan rows below visible area", () => {
    const scrollTop = 0;
    const visibleRows = Math.ceil(viewportH / ROW_HEIGHT);
    const { endIdx } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount: 200 });
    expect(endIdx).toBe(Math.min(200, visibleRows + OVERSCAN));
  });

  it("returns correct window when scrolled to middle of large list", () => {
    const lineCount = 10000;
    const scrollTop = 5000 * ROW_HEIGHT;
    const { startIdx, endIdx } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount });
    expect(startIdx).toBe(5000 - OVERSCAN);
    expect(endIdx).toBe(Math.min(lineCount, Math.ceil((scrollTop + viewportH) / ROW_HEIGHT) + OVERSCAN));
  });

  it("topPadHeight equals startIdx * ROW_HEIGHT", () => {
    const scrollTop = 50 * ROW_HEIGHT;
    const { startIdx, topPadHeight } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount: 200 });
    expect(topPadHeight).toBe(startIdx * ROW_HEIGHT);
  });

  it("bottomPadHeight equals (lineCount - endIdx) * ROW_HEIGHT", () => {
    const scrollTop = 50 * ROW_HEIGHT;
    const { endIdx, bottomPadHeight } = computeWindow({ scrollTop, clientHeight: viewportH, lineCount: 200 });
    expect(bottomPadHeight).toBe((200 - endIdx) * ROW_HEIGHT);
  });

  it("bottomPadHeight is never negative", () => {
    const { bottomPadHeight } = computeWindow({ scrollTop: 0, clientHeight: 9999, lineCount: 3 });
    expect(bottomPadHeight).toBeGreaterThanOrEqual(0);
  });

  it("exports ROW_HEIGHT = 18", () => {
    expect(ROW_HEIGHT).toBe(18);
  });

  it("exports SEPARATOR_HEIGHT = 18 (must equal ROW_HEIGHT to prevent drift)", () => {
    expect(SEPARATOR_HEIGHT).toBe(ROW_HEIGHT);
  });
});
