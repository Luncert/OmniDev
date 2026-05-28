export const MIN_PANE_W = 480;
export const MIN_PANE_H = 300;

export function calcMaxCols(windowW: number): number {
  if (windowW === 0) return 1;
  return Math.max(1, Math.floor(windowW / MIN_PANE_W));
}

export function calcMaxRows(windowH: number): number {
  if (windowH === 0) return 1;
  return Math.max(1, Math.floor(windowH / MIN_PANE_H));
}

/** How many panes fit on one page given the window size. */
export function calcPerPage(maxCols: number, maxRows: number): number {
  return maxCols * maxRows;
}

export function calcCols(panesOnPage: number, maxCols: number): number {
  return Math.min(panesOnPage, maxCols);
}

export function calcRows(panesOnPage: number, cols: number, maxRows: number): number {
  return Math.min(Math.ceil(panesOnPage / cols), maxRows);
}

/**
 * Returns the pane counts for each page.
 * All pages except the last are full (perPage).
 * If the remainder doesn't fill complete rows, it is moved to the last page as-is.
 * e.g. total=3, maxCols=2, perPage=4 → rem=3, 3%2=1 → page1 gets 2, page2 gets 1 → [2,1]
 */
export function pagesDistribution(total: number, perPage: number, maxCols = 1): number[] {
  if (total === 0) return [];
  const pages: number[] = [];
  let rem = total;
  while (rem > 0) {
    if (rem <= perPage) {
      const orphan = rem % maxCols;
      if (orphan > 0 && rem > maxCols) {
        // last full rows go on this page, orphan row goes to next page
        pages.push(rem - orphan);
        rem = orphan;
      } else {
        pages.push(rem);
        rem = 0;
      }
    } else {
      pages.push(perPage);
      rem -= perPage;
    }
  }
  return pages;
}
