import { describe, it, expect } from "vitest";
import {
  calcPerPage,
  calcCols,
  calcRows,
  pagesDistribution,
  calcMaxCols,
  calcMaxRows,
  MIN_PANE_W,
  MIN_PANE_H,
} from "./layout";

// Helper: compute full distribution given window dimensions and total panes
function dist(total: number, mc: number, mr: number) {
  return pagesDistribution(total, calcPerPage(mc, mr), mc);
}

// Helper: full page layout for a single page (cols × rows)
function layout(panesOnPage: number, mc: number, mr: number) {
  const cols = calcCols(panesOnPage, mc);
  const rows = calcRows(panesOnPage, cols, mr);
  return { cols, rows };
}

// ── calcMaxCols / calcMaxRows ─────────────────────────────────────────────────

describe("calcMaxCols", () => {
  it("0px → 1", () => expect(calcMaxCols(0)).toBe(1));
  it("479px → 1", () => expect(calcMaxCols(479)).toBe(1));
  it("480px → 1", () => expect(calcMaxCols(480)).toBe(1));
  it("960px → 2", () => expect(calcMaxCols(960)).toBe(2));
  it("1440px → 3", () => expect(calcMaxCols(1440)).toBe(3));
  it("1919px → 3", () => expect(calcMaxCols(1919)).toBe(3));
  it("1920px → 4", () => expect(calcMaxCols(1920)).toBe(4));
  it("MIN_PANE_W is 480", () => expect(MIN_PANE_W).toBe(480));
});

describe("calcMaxRows", () => {
  it("0px → 1", () => expect(calcMaxRows(0)).toBe(1));
  it("299px → 1", () => expect(calcMaxRows(299)).toBe(1));
  it("300px → 1", () => expect(calcMaxRows(300)).toBe(1));
  it("600px → 2", () => expect(calcMaxRows(600)).toBe(2));
  it("900px → 3", () => expect(calcMaxRows(900)).toBe(3));
  it("MIN_PANE_H is 300", () => expect(MIN_PANE_H).toBe(300));
});

// ── calcPerPage ───────────────────────────────────────────────────────────────

describe("calcPerPage", () => {
  it("1×1 = 1", () => expect(calcPerPage(1, 1)).toBe(1));
  it("2×1 = 2", () => expect(calcPerPage(2, 1)).toBe(2));
  it("1×2 = 2", () => expect(calcPerPage(1, 2)).toBe(2));
  it("2×2 = 4", () => expect(calcPerPage(2, 2)).toBe(4));
  it("3×2 = 6", () => expect(calcPerPage(3, 2)).toBe(6));
  it("2×3 = 6", () => expect(calcPerPage(2, 3)).toBe(6));
  it("3×3 = 9", () => expect(calcPerPage(3, 3)).toBe(9));
  it("4×3 = 12", () => expect(calcPerPage(4, 3)).toBe(12));
});

// ── pagesDistribution ─────────────────────────────────────────────────────────

describe("pagesDistribution: 3 cols × 2 rows (perPage=6)", () => {
  const mc = 3,
    mr = 2; // perPage = 6
  it("1  → [1]",         () => expect(dist(1,  mc, mr)).toEqual([1]));
  it("3  → [3]",         () => expect(dist(3,  mc, mr)).toEqual([3]));
  it("6  → [6]",         () => expect(dist(6,  mc, mr)).toEqual([6]));
  it("7  → [6,1]",       () => expect(dist(7,  mc, mr)).toEqual([6, 1]));
  it("8  → [6,2]",       () => expect(dist(8,  mc, mr)).toEqual([6, 2]));
  it("9  → [6,3]",       () => expect(dist(9,  mc, mr)).toEqual([6, 3]));
  it("11 → [6,3,2]",     () => expect(dist(11, mc, mr)).toEqual([6, 3, 2]));
  it("12 → [6,6]",       () => expect(dist(12, mc, mr)).toEqual([6, 6]));
  it("13 → [6,6,1]",     () => expect(dist(13, mc, mr)).toEqual([6, 6, 1]));

  it("all pages except last are a multiple of maxCols", () => {
    for (let total = 1; total <= 20; total++) {
      const pages = dist(total, mc, mr);
      for (const count of pages.slice(0, -1)) {
        expect(count % mc, `total=${total}: page count ${count} not multiple of mc`).toBe(0);
      }
    }
  });
});

describe("pagesDistribution: 2 cols × 2 rows (perPage=4)", () => {
  const mc = 2,
    mr = 2; // perPage = 4
  it("1  → [1]", () => expect(dist(1, mc, mr)).toEqual([1]));
  it("2  → [2]", () => expect(dist(2, mc, mr)).toEqual([2]));
  it("3  → [2,1]", () => expect(dist(3, mc, mr)).toEqual([2, 1]));
  it("4  → [4]", () => expect(dist(4, mc, mr)).toEqual([4]));
  it("5  → [4,1]", () => expect(dist(5, mc, mr)).toEqual([4, 1]));
  it("6  → [4,2]", () => expect(dist(6, mc, mr)).toEqual([4, 2]));
  it("8  → [4,4]", () => expect(dist(8, mc, mr)).toEqual([4, 4]));
  it("9  → [4,4,1]", () => expect(dist(9, mc, mr)).toEqual([4, 4, 1]));
});

describe("pagesDistribution: 1 col × 3 rows (perPage=3, narrow window)", () => {
  const mc = 1,
    mr = 3; // perPage = 3
  it("1  → [1]", () => expect(dist(1, mc, mr)).toEqual([1]));
  it("3  → [3]", () => expect(dist(3, mc, mr)).toEqual([3]));
  it("4  → [3,1]", () => expect(dist(4, mc, mr)).toEqual([3, 1]));
  it("6  → [3,3]", () => expect(dist(6, mc, mr)).toEqual([3, 3]));
  it("7  → [3,3,1]", () => expect(dist(7, mc, mr)).toEqual([3, 3, 1]));
});

describe("pagesDistribution: 4 cols × 3 rows (perPage=12, large window)", () => {
  const mc = 4,
    mr = 3; // perPage = 12
  it("12 → [12]", () => expect(dist(12, mc, mr)).toEqual([12]));
  it("13 → [12,1]", () => expect(dist(13, mc, mr)).toEqual([12, 1]));
  it("24 → [12,12]", () => expect(dist(24, mc, mr)).toEqual([12, 12]));
});

// ── calcCols ──────────────────────────────────────────────────────────────────

describe("calcCols", () => {
  it("1 pane, maxCols=3 → 1", () => expect(calcCols(1, 3)).toBe(1));
  it("2 panes, maxCols=3 → 2", () => expect(calcCols(2, 3)).toBe(2));
  it("3 panes, maxCols=3 → 3", () => expect(calcCols(3, 3)).toBe(3));
  it("4 panes, maxCols=3 → 3", () => expect(calcCols(4, 3)).toBe(3));
  it("1 pane, maxCols=1 → 1", () => expect(calcCols(1, 1)).toBe(1));
  it("5 panes, maxCols=2 → 2", () => expect(calcCols(5, 2)).toBe(2));
  it("1 pane, maxCols=2 → 1", () => expect(calcCols(1, 2)).toBe(1));
});

// ── calcRows ──────────────────────────────────────────────────────────────────

describe("calcRows", () => {
  it("1 pane, 1 col, maxRows=3 → 1", () => expect(calcRows(1, 1, 3)).toBe(1));
  it("2 panes, 2 cols, maxRows=3 → 1", () => expect(calcRows(2, 2, 3)).toBe(1));
  it("3 panes, 2 cols, maxRows=3 → 2", () => expect(calcRows(3, 2, 3)).toBe(2));
  it("6 panes, 3 cols, maxRows=3 → 2", () => expect(calcRows(6, 3, 3)).toBe(2));
  it("9 panes, 3 cols, maxRows=3 → 3", () => expect(calcRows(9, 3, 3)).toBe(3));
  it("capped by maxRows=2", () => expect(calcRows(9, 3, 2)).toBe(2));
  it("4 panes, 2 cols, maxRows=2 → 2", () => expect(calcRows(4, 2, 2)).toBe(2));
});

// ── end-to-end layout scenarios ───────────────────────────────────────────────

describe("end-to-end: narrow window (1 col × 2 rows, perPage=2)", () => {
  const mc = 1,
    mr = 2;
  it("1 pane: 1 page, 1×1", () => {
    expect(dist(1, mc, mr)).toEqual([1]);
    expect(layout(1, mc, mr)).toEqual({ cols: 1, rows: 1 });
  });
  it("2 panes: 1 page, 1×2", () => {
    expect(dist(2, mc, mr)).toEqual([2]);
    expect(layout(2, mc, mr)).toEqual({ cols: 1, rows: 2 });
  });
  it("3 panes: [2,1]", () => expect(dist(3, mc, mr)).toEqual([2, 1]));
  it("4 panes: [2,2]", () => expect(dist(4, mc, mr)).toEqual([2, 2]));
});

describe("end-to-end: medium window (2 cols × 2 rows, perPage=4)", () => {
  const mc = 2,
    mr = 2;
  it("3 panes: [2,1] — orphan pane pushed to next page", () => {
    expect(dist(3, mc, mr)).toEqual([2, 1]);
    expect(layout(2, mc, mr)).toEqual({ cols: 2, rows: 1 });
    expect(layout(1, mc, mr)).toEqual({ cols: 1, rows: 1 });
  });
  it("5 panes: [4,1] — last page is single pane", () => {
    expect(dist(5, mc, mr)).toEqual([4, 1]);
    expect(layout(1, mc, mr)).toEqual({ cols: 1, rows: 1 });
  });
  it("4 panes: single page 2×2", () => {
    expect(dist(4, mc, mr)).toEqual([4]);
    expect(layout(4, mc, mr)).toEqual({ cols: 2, rows: 2 });
  });
});

describe("end-to-end: wide window (3 cols × 3 rows, perPage=9)", () => {
  const mc = 3,
    mr = 3;
  it("9 panes: single page 3×3", () => {
    expect(dist(9, mc, mr)).toEqual([9]);
    expect(layout(9, mc, mr)).toEqual({ cols: 3, rows: 3 });
  });
  it("10 panes: [9,1]", () => expect(dist(10, mc, mr)).toEqual([9, 1]));
  it("11 panes: [9,2]", () => expect(dist(11, mc, mr)).toEqual([9, 2]));
  it("5 panes on last page: 3×2", () => expect(layout(5, mc, mr)).toEqual({ cols: 3, rows: 2 }));
  it("7 panes on last page: 3×3", () => expect(layout(7, mc, mr)).toEqual({ cols: 3, rows: 3 }));
});

describe("end-to-end: window resize changes layout mid-session", () => {
  // Simulates going from 3-col to 2-col window with 6 panes on screen
  it("6 panes, 3-col: 1 page [6]", () => expect(dist(6, 3, 2)).toEqual([6]));
  it("6 panes, 2-col: 2 pages [4,2]", () => expect(dist(6, 2, 2)).toEqual([4, 2]));
  it("6 panes, 1-col: 3 pages [2,2,2]", () => expect(dist(6, 1, 2)).toEqual([2, 2, 2]));
});
