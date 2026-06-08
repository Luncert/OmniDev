import { Component, createSignal, createEffect, createMemo, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RUN_SEPARATOR } from "../store";
import { computeVarWindow } from "../virtualWindow";
import { initHighlight, highlightLine, grammarReady, HighlightSpan } from "../highlight";
import { detectErrorLines } from "../errorDetector";
import { LineLayout } from "../lineLayout";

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

  // Bumped whenever LineLayout finishes a measurement batch (width change or
  // new lines), so win() re-runs with updated offsets.
  const [layoutVersion, setLayoutVersion] = createSignal(0);

  // Pre-computed layout — heights measured offline via Canvas measureText.
  // This decouples measurement from rendering so the virtual window is always
  // accurate before scrolling, eliminating blank areas on fast scroll.
  const layout = new LineLayout();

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

  const win = () => {
    layoutVersion(); // re-run when layout is updated
    const lineCount = props.lines.length;
    const ch = clientHeight();
    const offsets = layout.rowOffsets;

    if (autoScroll()) {
      const st = Math.max(0, layout.totalHeight - ch);
      return computeVarWindow({ scrollTop: st, clientHeight: ch, lineCount, offsets });
    }
    return computeVarWindow({ scrollTop: scrollTop(), clientHeight: ch, lineCount, offsets });
  };

  createEffect(() => {
    void props.lines.length;
    if (untrack(autoScroll)) {
      requestAnimationFrame(scrollToBottom);
    }
  });

  // Keep layout in sync with lines array.
  // Uses untrack to avoid making this effect re-run on layoutVersion changes.
  createEffect(() => {
    const lines = props.lines;
    const lineCount = lines.length;
    const layoutCount = untrack(() => layout.rowHeights.length);

    if (lineCount === 0) {
      layout.reset();
      setLayoutVersion(v => v + 1);
    } else if (lineCount > layoutCount) {
      layout.append(lines, layoutCount);
      setLayoutVersion(v => v + 1);
    } else if (lineCount < layoutCount) {
      // Lines were truncated (ring buffer shift) — full rebuild.
      layout.rebuildAll(lines);
      setLayoutVersion(v => v + 1);
    }
  });

  onMount(() => {
    if (!wrapRef) return;

    const ro = new ResizeObserver(() => {
      const h = wrapRef!.clientHeight;
      if (h !== clientHeight()) setClientHeight(h);

      // Available width = container width minus horizontal padding (10px each side).
      const w = wrapRef!.clientWidth - 20;
      if (w > 0) {
        layout.setWidth(w);
        layout.rebuildAll(props.lines);
        setLayoutVersion(v => v + 1);
      }
    });
    ro.observe(wrapRef);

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

    onCleanup(() => ro.disconnect());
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

  // Error block detection: memoized so it only re-runs when lines array changes,
  // not on every scroll event.
  const errorLines = createMemo(() => detectErrorLines(props.lines));

  return (
    <div ref={wrapRef} class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        <div style={{ height: `${win().topPadHeight}px` }} />
        <div>
          <For each={visibleLines()}>
            {(line, localI) => {
              const i = () => win().startIdx + localI();
              if (line === RUN_SEPARATOR) return <div class="log-separator" data-idx={i()} />;

              const isError = errorLines().has(i());
              const hlSpans: HighlightSpan[] = ready() ? highlightLine(line) : [];

              return (
                <div class={`log-line${isError ? " log-line--error" : ""}`} data-idx={i()}>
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
  const len = props.line.length;
  const hlCls = new Array<string | undefined>(len).fill(undefined);
  for (const hl of props.hlSpans) {
    for (let c = hl.start; c < hl.end && c < len; c++) {
      hlCls[c] = hl.cls;
    }
  }

  interface Chunk { text: string; cls?: string; url?: string }
  const chunks: Chunk[] = [];

  let start = 0;
  for (let c = 1; c <= len; c++) {
    const same = c < len && hlCls[c] === hlCls[c - 1];
    if (!same) {
      chunks.push({ text: props.line.slice(start, c), cls: hlCls[start] });
      start = c;
    }
  }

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
