import { Component, createSignal, createEffect, onMount, onCleanup, For } from "solid-js";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi } from "../ansi";
import { computeWindow, ROW_HEIGHT } from "../virtualWindow";

interface Props {
  lines: string[];
}

const LogRenderer: Component<Props> = (props) => {
  let containerRef: HTMLDivElement | undefined;
  let topPadRef: HTMLDivElement | undefined;
  let bottomPadRef: HTMLDivElement | undefined;

  const [autoScroll, setAutoScroll] = createSignal(true);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [clientHeight, setClientHeight] = createSignal(300);

  const window = () => computeWindow({
    scrollTop: scrollTop(),
    clientHeight: clientHeight(),
    lineCount: props.lines.length,
  });

  // Sync padding divs and auto-scroll
  createEffect(() => {
    const { startIdx, endIdx, topPadHeight, bottomPadHeight } = window();
    void startIdx; void endIdx; // track dependency
    if (topPadRef) topPadRef.style.height = `${topPadHeight}px`;
    if (bottomPadRef) bottomPadRef.style.height = `${bottomPadHeight}px`;
    if (autoScroll() && containerRef) {
      containerRef.scrollTop = containerRef.scrollHeight;
    }
  });

  onMount(() => {
    if (!containerRef) return;
    const ro = new ResizeObserver(() => {
      setClientHeight(containerRef!.clientHeight);
    });
    ro.observe(containerRef);
    onCleanup(() => ro.disconnect());
  });

  function onScroll() {
    if (!containerRef) return;
    const st = containerRef.scrollTop;
    const sh = containerRef.scrollHeight;
    const ch = containerRef.clientHeight;
    setScrollTop(st);
    setClientHeight(ch);
    setAutoScroll(sh - st - ch < 4);
  }

  const visibleLines = () => {
    const { startIdx, endIdx } = window();
    return props.lines.slice(startIdx, endIdx);
  };

  return (
    <div class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        <div ref={topPadRef} />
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
        <div ref={bottomPadRef} />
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
