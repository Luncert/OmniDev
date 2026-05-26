import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi } from "../ansi";
import { computeWindow } from "../virtualWindow";

interface Props {
  lines: string[];
}

const LogRenderer: Component<Props> = (props) => {
  let wrapRef: HTMLDivElement | undefined;
  let containerRef: HTMLDivElement | undefined;

  const [autoScroll, setAutoScroll] = createSignal(true);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [clientHeight, setClientHeight] = createSignal(300);

  const window = () => computeWindow({
    scrollTop: scrollTop(),
    clientHeight: clientHeight(),
    lineCount: props.lines.length,
  });

  // Auto-scroll when new lines arrive — only depends on line count.
  // Uses untrack for autoScroll/containerRef to avoid feedback loops.
  createEffect(() => {
    void props.lines.length; // track only line count
    if (untrack(autoScroll) && containerRef) {
      const el = containerRef;
      // defer until after DOM update so scrollHeight is current
      queueMicrotask(() => { el.scrollTop = el.scrollHeight; });
    }
  });

  // Observe wrapRef (the outer flex container), not containerRef.
  onMount(() => {
    if (!wrapRef) return;
    const ro = new ResizeObserver(() => {
      const h = wrapRef!.clientHeight;
      if (h !== clientHeight()) setClientHeight(h);
    });
    ro.observe(wrapRef);
    onCleanup(() => ro.disconnect());
  });

  function onScroll() {
    if (!containerRef) return;
    const st = containerRef.scrollTop;
    const sh = containerRef.scrollHeight;
    const ch = containerRef.clientHeight;
    setScrollTop(st);
    setAutoScroll(sh - st - ch < 4);
  }

  const visibleLines = () => {
    const { startIdx, endIdx } = window();
    return props.lines.slice(startIdx, endIdx);
  };

  return (
    <div ref={wrapRef} class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        <div style={{ height: `${window().topPadHeight}px` }} />
        <div>
          <For each={visibleLines()}>
            {(line, localI) => {
              const i = () => window().startIdx + localI();
              if (line === RUN_SEPARATOR) return <div class="log-separator" data-idx={i()} />;
              const spans = parseAnsi(line);
              return (
                <div class="log-line" data-idx={i()}>
                  <For each={spans}>
                    {(span) => {
                      const style: Record<string, string> = {};
                      if (span.fg) style.color = span.fg;
                      if (span.bg) style["background-color"] = span.bg;
                      if (span.bold) style["font-weight"] = "bold";
                      if (span.dim) style.opacity = "0.6";
                      return <span style={style}>{span.text}</span>;
                    }}
                  </For>
                </div>
              );
            }}
          </For>
        </div>
        <div style={{ height: `${window().bottomPadHeight}px` }} />
      </div>
      {!autoScroll() && (
        <button
          class="jump-to-bottom"
          onClick={() => {
            setAutoScroll(true);
            if (containerRef) containerRef.scrollTop = containerRef.scrollHeight;
          }}
        >
          ↓ Jump to bottom
        </button>
      )}
    </div>
  );
};

export default LogRenderer;
