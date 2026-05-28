/**
 * Offline line-height layout using Canvas measureText.
 *
 * Decouples height measurement from rendering so the virtual window always
 * has accurate offsets before scrolling, eliminating the blank-area problem
 * caused by measuring rows after they are rendered.
 *
 * Design:
 *  - One off-screen Canvas context is kept per LineLayout instance.
 *  - charWidth = width of a single "x" in the monospace font. For a
 *    monospace font all ASCII chars are the same width, so one measurement
 *    suffices.  measureText() is used for full lines to handle CJK (double
 *    width) and mixed content correctly.
 *  - \t is expanded to TAB_WIDTH spaces before measuring because browsers
 *    expand tabs visually but Canvas measureText does not.
 *  - containerCols = floor(availableWidth / charWidth).  Lines wider than
 *    containerCols wrap; height = ceil(lineVisualWidth / availableWidth) *
 *    ROW_HEIGHT.  We use measureText on the full line so CJK width is
 *    handled by the font engine, not by us.
 */

import { ROW_HEIGHT } from "./virtualWindow";

const TAB_WIDTH = 8;
const TAB_SPACES = " ".repeat(TAB_WIDTH);
const FONT = "13px ui-monospace, SFMono-Regular, Menlo, monospace";

function expandTabs(line: string): string {
  return line.includes("\t") ? line.split("\t").join(TAB_SPACES) : line;
}

export class LineLayout {
  private ctx: OffscreenCanvasRenderingContext2D;
  private availableWidth = 0;

  rowHeights: number[] = [];
  rowOffsets: number[] = [0]; // length = rowHeights.length + 1

  constructor() {
    const canvas = new OffscreenCanvas(1, 1);
    this.ctx = canvas.getContext("2d")!;
    this.ctx.font = FONT;
  }

  /** Call when the container's available pixel width changes (window resize). */
  setWidth(width: number) {
    if (width === this.availableWidth) return;
    this.availableWidth = width;
  }

  /** Append new lines (streaming). Only computes heights for the new slice. */
  append(lines: string[], fromIdx: number) {
    if (this.availableWidth === 0) {
      // Width not yet known — fill with default height; will be corrected on setWidth.
      for (let i = fromIdx; i < lines.length; i++) {
        this.rowHeights.push(ROW_HEIGHT);
        this.rowOffsets.push(this.rowOffsets[this.rowOffsets.length - 1] + ROW_HEIGHT);
      }
      return;
    }
    for (let i = fromIdx; i < lines.length; i++) {
      const h = this._measureHeight(lines[i]);
      this.rowHeights.push(h);
      this.rowOffsets.push(this.rowOffsets[this.rowOffsets.length - 1] + h);
    }
  }

  /** Full reset when lines array is cleared (service restart). */
  reset() {
    this.rowHeights = [];
    this.rowOffsets = [0];
  }

  /** Rebuild all heights when width changes, using current lines array. */
  rebuildAll(lines: string[]) {
    if (this.availableWidth === 0) return;
    this.rowHeights = new Array(lines.length);
    this.rowOffsets = new Array(lines.length + 1);
    this.rowOffsets[0] = 0;
    for (let i = 0; i < lines.length; i++) {
      const h = this._measureHeight(lines[i]);
      this.rowHeights[i] = h;
      this.rowOffsets[i + 1] = this.rowOffsets[i] + h;
    }
  }

  private _measureHeight(line: string): number {
    if (!line || this.availableWidth <= 0) return ROW_HEIGHT;
    const expanded = expandTabs(line);
    const w = this.ctx.measureText(expanded).width;
    const rows = Math.max(1, Math.ceil(w / this.availableWidth));
    return rows * ROW_HEIGHT;
  }

  get totalHeight(): number {
    return this.rowOffsets[this.rowOffsets.length - 1];
  }
}
