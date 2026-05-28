import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RUN_SEPARATOR } from "../store";
import { computeWindow, ROW_HEIGHT } from "../virtualWindow";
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

  // When autoScroll is on, anchor the window to the bottom using lineCount
  // directly — scrollTop from the DOM lags behind because layout hasn't
  // completed yet when new lines arrive. This ensures the bottom lines are
  // always rendered even before the browser fires a scroll event.
  const win = () => {
    const lineCount = props.lines.length;
    if (autoScroll()) {
      const ch = clientHeight();
      const totalHeight = lineCount * ROW_HEIGHT;
      const st = Math.max(0, totalHeight - ch);
      return computeWindow({ scrollTop: st, clientHeight: ch, lineCount });
    }
    return computeWindow({ scrollTop: scrollTop(), clientHeight: clientHeight(), lineCount });
  };

  createEffect(() => {
    void props.lines.length;
    if (untrack(autoScroll)) {
      requestAnimationFrame(scrollToBottom);
    }
  });

  onMount(() => {
    if (!wrapRef) return;
    const ro = new ResizeObserver(() => {
      const h = wrapRef!.clientHeight;
      if (h !== clientHeight()) setClientHeight(h);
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
