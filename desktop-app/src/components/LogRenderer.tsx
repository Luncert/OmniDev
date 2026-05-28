import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi, stripControls, AnsiSpan } from "../ansi";
import { computeWindow } from "../virtualWindow";
import { initHighlight, highlightLine, grammarReady, HighlightSpan } from "../highlight";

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
  // Trigger a re-render once the grammar finishes loading (first mount only)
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

  const win = () => computeWindow({
    scrollTop: scrollTop(),
    clientHeight: clientHeight(),
    lineCount: props.lines.length,
  });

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

  return (
    <div ref={wrapRef} class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        <div style={{ height: `${win().topPadHeight}px` }} />
        <div>
          <For each={visibleLines()}>
            {(line, localI) => {
              const i = () => win().startIdx + localI();
              if (line === RUN_SEPARATOR) return <div class="log-separator" data-idx={i()} />;

              const cleaned = stripControls(line);
              const ansiSpans = parseAnsi(cleaned);
              const hasAnsiColor = ansiSpans.some(s => s.fg || s.bg);
              const hlSpans: HighlightSpan[] = (!hasAnsiColor && ready())
                ? highlightLine(cleaned)
                : [];

              return (
                <div class="log-line" data-idx={i()}>
                  <RenderLine ansiSpans={ansiSpans} hlSpans={hlSpans} rawLine={cleaned} />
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
// Renders a line by merging ANSI spans (which carry fg/bg/url) with syntax-
// highlight spans (which carry CSS class, indexed into the raw line).
// Strategy: walk the raw line character by character using both span lists.

interface Chunk {
  text: string;
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  url?: string;
  cls?: string;
}

function buildChunks(rawLine: string, ansiSpans: AnsiSpan[], hlSpans: HighlightSpan[]): Chunk[] {
  // Build per-character annotation arrays
  const len = rawLine.length;
  // ansi attributes per char: index into ansiSpans
  const ansiIdx = new Int32Array(len).fill(-1);
  let pos = 0;
  for (let ai = 0; ai < ansiSpans.length; ai++) {
    const span = ansiSpans[ai];
    for (let c = 0; c < span.text.length && pos < len; c++, pos++) {
      ansiIdx[pos] = ai;
    }
  }

  // hl class per char
  const hlCls = new Array<string | undefined>(len).fill(undefined);
  for (const hl of hlSpans) {
    for (let c = hl.start; c < hl.end && c < len; c++) {
      hlCls[c] = hl.cls;
    }
  }

  // Merge into chunks: emit a new chunk whenever either ansiIdx or hlCls changes
  const chunks: Chunk[] = [];
  let start = 0;
  for (let c = 1; c <= len; c++) {
    const same = c < len
      && ansiIdx[c] === ansiIdx[c - 1]
      && hlCls[c] === hlCls[c - 1];
    if (!same) {
      const ai = ansiIdx[start];
      const span = ai >= 0 ? ansiSpans[ai] : undefined;
      chunks.push({
        text: rawLine.slice(start, c),
        fg: span?.fg,
        bg: span?.bg,
        bold: span?.bold,
        dim: span?.dim,
        url: span?.url,
        cls: hlCls[start],
      });
      start = c;
    }
  }
  return chunks;
}

function RenderLine(props: { ansiSpans: AnsiSpan[]; hlSpans: HighlightSpan[]; rawLine: string }) {
  const chunks = buildChunks(props.rawLine, props.ansiSpans, props.hlSpans);
  return (
    <For each={chunks}>
      {(chunk) => {
        const style: Record<string, string> = {};
        if (chunk.fg) style.color = chunk.fg;
        if (chunk.bg) style["background-color"] = chunk.bg;
        if (chunk.bold) style["font-weight"] = "bold";
        if (chunk.dim) style.opacity = "0.6";

        if (chunk.url) {
          return (
            <span style={style} class={`log-url${chunk.cls ? ` ${chunk.cls}` : ""}`}
              onClick={(e) => { if (e.metaKey) { e.preventDefault(); void openUrl(chunk.url!); } }}>
              {chunk.text}
            </span>
          );
        }
        if (chunk.cls || Object.keys(style).length > 0) {
          return <span style={style} class={chunk.cls}>{chunk.text}</span>;
        }
        return <span>{chunk.text}</span>;
      }}
    </For>
  );
}

export default LogRenderer;
