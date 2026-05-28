import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RUN_SEPARATOR } from "../store";
import { computeVarWindow, ROW_HEIGHT } from "../virtualWindow";
import { initHighlight, highlightLine, grammarReady, HighlightSpan } from "../highlight";
import { detectErrorLines } from "../errorDetector";

interface Props {
  lines: string[];
  initialScrollTop?: number;
  initialAutoScroll?: boolean;
  onAtBottom?: () => void;
  onNotAtBottom?: () => void;
  onScrollChange?: (scrollTop: number, autoScroll: boolean) => void;
  ref?: (api: LogRendererApi) => void;
}

export interface LogRendererApi {
  scrollToBottom: () => void;
}

initHighlight().catch(() => {});

const LogRenderer: Component<Props> = (props) => {
  let wrapRef: HTMLDivElement | undefined;
  let containerRef: HTMLDivElement | undefined;

  const [autoScroll, setAutoScroll] = createSignal(props.initialAutoScroll ?? true);
  const [scrollTop, setScrollTop] = createSignal(props.initialScrollTop ?? 0);
  const [clientHeight, setClientHeight] = createSignal(300);
  const [ready, setReady] = createSignal(grammarReady);
  initHighlight().then(() => setReady(true)).catch(() => {});

  // Measurement version — bumped when ResizeObserver updates rowHeights/rowOffsets.
  // Reading this in win() makes it re-run after each measurement batch.
  const [measureVersion, setMeasureVersion] = createSignal(0);

  // Mutable (not reactive) height/offset arrays.
  // rowHeights[i] = actual pixel height of lines[i] (default ROW_HEIGHT until measured).
  // rowOffsets[i] = cumulative sum of heights[0..i-1]; length = lineCount + 1.
  let rowHeights: number[] = [];
  let rowOffsets: number[] = [0];

  function resetHeights(lineCount: number) {
    rowHeights = new Array(lineCount).fill(ROW_HEIGHT);
    rowOffsets = new Array(lineCount + 1);
    rowOffsets[0] = 0;
    for (let i = 0; i < lineCount; i++) rowOffsets[i + 1] = rowOffsets[i] + ROW_HEIGHT;
  }

  function growHeights(oldCount: number, newCount: number) {
    for (let i = oldCount; i < newCount; i++) {
      rowHeights.push(ROW_HEIGHT);
      rowOffsets.push(rowOffsets[i] + ROW_HEIGHT);
    }
  }

  let programmingScroll = false;

  function scrollToBottom() {
    if (!containerRef) return;
    programmingScroll = true;
    containerRef.scrollTop = containerRef.scrollHeight;
    setTimeout(() => { programmingScroll = false; }, 0);
  }

  if (props.ref) {
    props.ref({ scrollToBottom });
  }

  // When autoScroll is on, anchor the virtual window to the bottom using
  // measured rowOffsets so that the correct rows are rendered before the DOM
  // fires a scroll event (which lags behind layout).
  const win = () => {
    measureVersion(); // re-run when ResizeObserver reports new heights
    const lineCount = props.lines.length;
    // Keep rowHeights/rowOffsets in sync with lines array size.
    if (rowHeights.length > lineCount) {
      resetHeights(lineCount);
    } else if (rowHeights.length < lineCount) {
      growHeights(rowHeights.length, lineCount);
    }
    const ch = clientHeight();
    if (autoScroll()) {
      // Use measured total height instead of lineCount * ROW_HEIGHT — this is
      // the key fix: long wrapped lines make scrollHeight >> lineCount * ROW_HEIGHT,
      // so without this correction topPadHeight jumps backward near the bottom.
      const st = Math.max(0, rowOffsets[lineCount] - ch);
      return computeVarWindow({ scrollTop: st, clientHeight: ch, lineCount, offsets: rowOffsets });
    }
    return computeVarWindow({ scrollTop: scrollTop(), clientHeight: ch, lineCount, offsets: rowOffsets });
  };

  createEffect(() => {
    void props.lines.length;
    if (untrack(autoScroll)) {
      requestAnimationFrame(scrollToBottom);
    }
  });

  // Single ResizeObserver for all visible row elements.
  let rowRO: ResizeObserver | undefined;

  onMount(() => {
    if (!wrapRef) return;

    // Container height observer (unchanged).
    const containerRO = new ResizeObserver(() => {
      const h = wrapRef!.clientHeight;
      if (h !== clientHeight()) setClientHeight(h);
    });
    containerRO.observe(wrapRef);

    // Row height observer — shared across all visible rows.
    rowRO = new ResizeObserver((entries) => {
      let minChangedIdx = Infinity;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const idx = parseInt(el.dataset.idx ?? "-1", 10);
        if (idx < 0 || idx >= rowHeights.length) continue;
        const newH = entry.borderBoxSize?.[0]?.blockSize ?? (el as HTMLElement).offsetHeight;
        if (newH !== rowHeights[idx]) {
          rowHeights[idx] = newH;
          if (idx < minChangedIdx) minChangedIdx = idx;
        }
      }
      if (minChangedIdx < Infinity) {
        // Rebuild offsets from the first changed index forward (O(N) but N ≤ 10k).
        for (let i = minChangedIdx; i < rowHeights.length; i++) {
          rowOffsets[i + 1] = rowOffsets[i] + rowHeights[i];
        }
        setMeasureVersion(v => v + 1);
      }
    });

    if (!(props.initialAutoScroll ?? true) && (props.initialScrollTop ?? 0) > 0) {
      requestAnimationFrame(() => {
        if (containerRef) {
          programmingScroll = true;
          containerRef.scrollTop = props.initialScrollTop!;
          setScrollTop(props.initialScrollTop!);
          setTimeout(() => { programmingScroll = false; }, 0);
        }
      });
    }

    onCleanup(() => {
      containerRO.disconnect();
      rowRO?.disconnect();
    });
  });

  function onScroll() {
    if (!containerRef || programmingScroll) return;
    const st = containerRef.scrollTop;
    const sh = containerRef.scrollHeight;
    const ch = containerRef.clientHeight;
    const atBottom = sh - st - ch < 4;
    if (atBottom) {
      if (!autoScroll()) {
        setAutoScroll(true);
        setScrollTop(sh - ch);
        props.onAtBottom?.();
        props.onScrollChange?.(sh - ch, true);
      }
    } else {
      if (autoScroll()) {
        setAutoScroll(false);
        props.onNotAtBottom?.();
      }
      setScrollTop(st);
      props.onScrollChange?.(st, false);
    }
  }

  const visibleLines = () => {
    const { startIdx, endIdx } = win();
    return props.lines.slice(startIdx, endIdx);
  };

  // Error block detection runs on the full lines array (not just visible window)
  // so block boundaries are always correct even at scroll edges.
  const errorLines = () => detectErrorLines(props.lines);

  return (
    <div ref={wrapRef} class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        <div style={{ height: `${win().topPadHeight}px` }} />
        <div>
          <For each={visibleLines()}>
            {(line, localI) => {
              const i = () => win().startIdx + localI();
              let rowEl: HTMLDivElement | undefined;

              onMount(() => { if (rowEl && rowRO) rowRO.observe(rowEl); });
              onCleanup(() => { if (rowEl && rowRO) rowRO.unobserve(rowEl); });

              if (line === RUN_SEPARATOR) {
                return <div ref={rowEl} class="log-separator" data-idx={i()} />;
              }

              const isError = errorLines().has(i());
              const hlSpans: HighlightSpan[] = ready() ? highlightLine(line) : [];

              return (
                <div ref={rowEl} class={`log-line${isError ? " log-line--error" : ""}`} data-idx={i()}>
                  <RenderLine line={line} hlSpans={hlSpans} />
                </div>
              );
            }}
          </For>
        </div>
        <div style={{ height: `${win().bottomPadHeight}px` }} />
      </div>
    </div>
  );
};

// ── RenderLine ────────────────────────────────────────────────────────────────

const URL_RE = /https?:\/\/[^\s]*/g;

function RenderLine(props: { line: string; hlSpans: HighlightSpan[] }) {
  // Build per-character highlight class array
  const len = props.line.length;
  const hlCls = new Array<string | undefined>(len).fill(undefined);
  for (const hl of props.hlSpans) {
    for (let c = hl.start; c < hl.end && c < len; c++) {
      hlCls[c] = hl.cls;
    }
  }

  // Merge into chunks: emit new chunk when class changes or URL boundary
  interface Chunk { text: string; cls?: string; url?: string }
  const chunks: Chunk[] = [];

  // First pass: split by highlight class boundaries
  let start = 0;
  for (let c = 1; c <= len; c++) {
    const same = c < len && hlCls[c] === hlCls[c - 1];
    if (!same) {
      chunks.push({ text: props.line.slice(start, c), cls: hlCls[start] });
      start = c;
    }
  }

  // Second pass: within each chunk, split out URLs
  const final: Chunk[] = [];
  for (const chunk of chunks) {
    URL_RE.lastIndex = 0;
    let last = 0;
    let found = false;
    for (const m of chunk.text.matchAll(URL_RE)) {
      found = true;
      if (m.index! > last) final.push({ text: chunk.text.slice(last, m.index), cls: chunk.cls });
      final.push({ text: m[0], cls: chunk.cls, url: m[0] });
      last = m.index! + m[0].length;
    }
    if (!found) {
      final.push(chunk);
    } else if (last < chunk.text.length) {
      final.push({ text: chunk.text.slice(last), cls: chunk.cls });
    }
  }

  return (
    <For each={final}>
      {(chunk) => {
        if (chunk.url) {
          return (
            <span class={`log-url${chunk.cls ? ` ${chunk.cls}` : ""}`}
              onClick={(e) => { if (e.metaKey) { e.preventDefault(); void openUrl(chunk.url!); } }}>
              {chunk.text}
            </span>
          );
        }
        if (chunk.cls) return <span class={chunk.cls}>{chunk.text}</span>;
        return <span>{chunk.text}</span>;
      }}
    </For>
  );
}

export default LogRenderer;
