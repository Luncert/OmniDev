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

export function calcPerPage(total: number, maxCols: number, maxRows: number): number {
  const c = Math.min(maxCols, 3);
  const maxCap = Math.min(c * Math.min(maxRows, 3), 9);
  const lastPageOk = (cap: number) => {
    const last = total % cap === 0 ? cap : total % cap;
    return last <= 2 || last % c === 0;
  };
  for (let cap = maxCap; cap >= c; cap -= c) {
    if (lastPageOk(cap) && cap * 2 >= total) return cap;
  }
  return maxCap;
}

export function calcCols(panesOnPage: number, maxCols: number): number {
  return Math.min(panesOnPage, maxCols);
}

export function calcRows(panesOnPage: number, cols: number, maxRows: number): number {
  return Math.min(Math.ceil(panesOnPage / cols), maxRows);
}

/** Returns the pane counts for each page given total panes and a perPage value. */
export function pagesDistribution(total: number, perPage: number): number[] {
  if (total === 0) return [];
  const pages: number[] = [];
  let rem = total;
  while (rem > 0) {
    const n = Math.min(perPage, rem);
    pages.push(n);
    rem -= n;
  }
  return pages;
}
