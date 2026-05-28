import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi } from "../ansi";
import { computeWindow } from "../virtualWindow";
import { initHighlight, highlightLine, HighlightSpan } from "../highlight";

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

// Kick off grammar loading as soon as the module is imported
initHighlight().catch(() => {});

const LogRenderer: Component<Props> = (props) => {
  let wrapRef: HTMLDivElement | undefined;
  let containerRef: HTMLDivElement | undefined;

  const [autoScroll, setAutoScroll] = createSignal(props.initialAutoScroll ?? true);
  const [scrollTop, setScrollTop] = createSignal(props.initialScrollTop ?? 0);
  const [clientHeight, setClientHeight] = createSignal(300);
  // Trigger re-render once grammar is ready
  const [grammarReady, setGrammarReady] = createSignal(false);

  initHighlight().then(() => setGrammarReady(true)).catch(() => {});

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

              const spans = parseAnsi(line);
              // Only apply syntax highlighting when grammar is loaded and line has no ANSI color
              const hasAnsiColor = spans.some(s => s.fg || s.bg);
              const hlSpans: HighlightSpan[] = (!hasAnsiColor && grammarReady())
                ? highlightLine(line)
                : [];

              return (
                <div class="log-line" data-idx={i()}>
                  <For each={spans}>
                    {(span) => {
                      const style: Record<string, string> = {};
                      if (span.bold) style["font-weight"] = "bold";
                      if (span.dim) style.opacity = "0.6";

                      if (span.fg || span.bg) {
                        // ANSI-colored span: use ANSI colors directly
                        if (span.fg) style.color = span.fg;
                        if (span.bg) style["background-color"] = span.bg;
                        if (span.url) {
                          return (
                            <span style={style} class="log-url"
                              onClick={(e) => { if (e.metaKey) { e.preventDefault(); void openUrl(span.url!); } }}>
                              {span.text}
                            </span>
                          );
                        }
                        return <span style={style}>{span.text}</span>;
                      }

                      // Plain text span: split by highlight marks
                      return <HighlightedText text={span.text} spans={hlSpans} style={style} url={span.url} />;
                    }}
                  </For>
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

// Renders a plain-text span split by syntax-highlight marks
function HighlightedText(props: {
  text: string;
  spans: HighlightSpan[];
  style: Record<string, string>;
  url?: string;
}) {
  const relevant = props.spans.filter(s => s.end > 0 && s.start < props.text.length);
  if (relevant.length === 0) {
    if (props.url) {
      return (
        <span style={props.style} class="log-url"
          onClick={(e) => { if (e.metaKey) { e.preventDefault(); void openUrl(props.url!); } }}>
          {props.text}
        </span>
      );
    }
    return <span style={props.style}>{props.text}</span>;
  }

  const chunks: { text: string; cls?: string }[] = [];
  let prev = 0;
  for (const hl of relevant) {
    if (hl.start > prev) chunks.push({ text: props.text.slice(prev, hl.start) });
    chunks.push({ text: props.text.slice(hl.start, hl.end), cls: hl.cls });
    prev = hl.end;
  }
  if (prev < props.text.length) chunks.push({ text: props.text.slice(prev) });

  return (
    <span style={props.style}>
      <For each={chunks}>
        {(chunk) => <span class={chunk.cls}>{chunk.text}</span>}
      </For>
    </span>
  );
}

export default LogRenderer;
