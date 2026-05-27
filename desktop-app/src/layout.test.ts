import { describe, it, expect } from "vitest";
import { calcPerPage, calcCols, calcRows, pagesDistribution, MIN_PANE_W, MIN_PANE_H } from "./layout";

// Simulate a typical wide window: 3 cols, 3 rows → maxCap = 9
const MC = 3; // maxCols
const MR = 3; // maxRows

function dist(total: number, mc = MC, mr = MR) {
  return pagesDistribution(total, calcPerPage(total, mc, mr));
}

// ── calcPerPage + distribution ───────────────────────────────────────────────

describe("layout: pane distribution (3 cols, 3 rows)", () => {
  it("1 pane → single page", () => expect(dist(1)).toEqual([1]));
  it("2 panes → single page", () => expect(dist(2)).toEqual([2]));
  it("3 panes → single page", () => expect(dist(3)).toEqual([3]));

  it("4 panes → 3 + 1", () => expect(dist(4)).toEqual([3, 1]));
  it("5 panes → 3 + 2", () => expect(dist(5)).toEqual([3, 2]));

  it("6 panes → single page", () => expect(dist(6)).toEqual([6]));

  it("7 panes → 6 + 1", () => expect(dist(7)).toEqual([6, 1]));
  it("8 panes → 6 + 2", () => expect(dist(8)).toEqual([6, 2]));

  it("9 panes → single page", () => expect(dist(9)).toEqual([9]));

  it("10 panes → 9 + 1", () => expect(dist(10)).toEqual([9, 1]));
  it("11 panes → 9 + 2", () => expect(dist(11)).toEqual([9, 2]));
  it("12 panes → 9 + 3", () => expect(dist(12)).toEqual([9, 3]));
  it("13 panes → 9 + 4", () => expect(dist(13)).toEqual([9, 4]));
  it("14 panes → 9 + 5", () => expect(dist(14)).toEqual([9, 5]));
  it("15 panes → 9 + 6", () => expect(dist(15)).toEqual([9, 6]));
  it("16 panes → 9 + 7", () => expect(dist(16)).toEqual([9, 7]));
  it("17 panes → 9 + 8", () => expect(dist(17)).toEqual([9, 8]));
  it("18 panes → 9 + 9", () => expect(dist(18)).toEqual([9, 9]));

  it("no middle page has an incomplete row", () => {
    for (let total = 1; total <= 18; total++) {
      const pages = dist(total);
      const middlePages = pages.slice(0, -1);
      for (const count of middlePages) {
        expect(count % MC, `total=${total}: middle page has ${count} panes`).toBe(0);
      }
    }
  });
});

// ── calcCols ─────────────────────────────────────────────────────────────────

describe("calcCols", () => {
  it("1 pane on page → 1 col", () => expect(calcCols(1, 3)).toBe(1));
  it("2 panes on page → 2 cols", () => expect(calcCols(2, 3)).toBe(2));
  it("3 panes on page → 3 cols", () => expect(calcCols(3, 3)).toBe(3));
  it("4 panes on page → 3 cols (maxCols cap)", () => expect(calcCols(4, 3)).toBe(3));
  it("6 panes on page → 3 cols", () => expect(calcCols(6, 3)).toBe(3));
});

// ── calcRows ─────────────────────────────────────────────────────────────────

describe("calcRows", () => {
  it("1 pane, 1 col → 1 row", () => expect(calcRows(1, 1, 3)).toBe(1));
  it("2 panes, 2 cols → 1 row", () => expect(calcRows(2, 2, 3)).toBe(1));
  it("3 panes, 3 cols → 1 row", () => expect(calcRows(3, 3, 3)).toBe(1));
  it("6 panes, 3 cols → 2 rows", () => expect(calcRows(6, 3, 3)).toBe(2));
  it("9 panes, 3 cols → 3 rows", () => expect(calcRows(9, 3, 3)).toBe(3));
  it("capped by maxRows", () => expect(calcRows(12, 3, 3)).toBe(3));
});

// ── last page fills cleanly (1 or 2 use all cols; multiples of 3 fill rows) ─

describe("last page has no empty row (cols self-adjusts for 1 and 2)", () => {
  const cases: [number, number, number][] = [
    // [panesOnLastPage, expectedCols, expectedRows]
    [1, 1, 1],
    [2, 2, 1],
    [3, 3, 1],
    [6, 3, 2],
  ];
  for (const [n, expectedCols, expectedRows] of cases) {
    it(`${n} panes on last page → ${expectedCols} cols × ${expectedRows} rows`, () => {
      const c = calcCols(n, 3);
      const r = calcRows(n, c, 3);
      expect(c).toBe(expectedCols);
      expect(r).toBe(expectedRows);
      expect(c * r).toBeGreaterThanOrEqual(n); // no pane left out
      expect(c * r - n).toBeLessThan(c);       // less than one full row of empty cells
    });
  }
});

// ── window size → maxCols / maxRows ──────────────────────────────────────────

describe("MIN_PANE dimensions", () => {
  it("MIN_PANE_W is 480", () => expect(MIN_PANE_W).toBe(480));
  it("MIN_PANE_H is 300", () => expect(MIN_PANE_H).toBe(300));
});
