import { Component, createSignal, createEffect, onMount, onCleanup } from "solid-js";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi } from "../ansi";

interface Props {
  lines: string[];
}

const ROW_HEIGHT = 18;
const OVERSCAN = 20;

function renderLine(line: string): HTMLDivElement {
  const div = document.createElement("div");
  div.className = "log-line";
  for (const span of parseAnsi(line)) {
    const el = document.createElement("span");
    el.textContent = span.text;
    if (span.fg) el.style.color = span.fg;
    if (span.bg) el.style.backgroundColor = span.bg;
    if (span.bold) el.style.fontWeight = "bold";
    if (span.dim) el.style.opacity = "0.6";
    div.appendChild(el);
  }
  return div;
}

const LogRenderer: Component<Props> = (props) => {
  let containerRef: HTMLDivElement | undefined;
  let topPadRef: HTMLDivElement | undefined;
  let bottomPadRef: HTMLDivElement | undefined;
  let innerRef: HTMLDivElement | undefined;

  const [autoScroll, setAutoScroll] = createSignal(true);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [clientHeight, setClientHeight] = createSignal(300);

  // Derived visible range
  const startIdx = () => Math.max(0, Math.floor(scrollTop() / ROW_HEIGHT) - OVERSCAN);
  const endIdx = () => Math.min(
    props.lines.length,
    Math.ceil((scrollTop() + clientHeight()) / ROW_HEIGHT) + OVERSCAN
  );

  // Sync padding divs and auto-scroll
  createEffect(() => {
    const total = props.lines.length * ROW_HEIGHT;
    const start = startIdx();
    const end = endIdx();
    if (topPadRef) topPadRef.style.height = `${start * ROW_HEIGHT}px`;
    if (bottomPadRef) bottomPadRef.style.height = `${Math.max(0, (props.lines.length - end) * ROW_HEIGHT)}px`;
    void total; // track dependency
    if (autoScroll() && containerRef) {
      containerRef.scrollTop = total;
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

  const visibleLines = () => props.lines.slice(startIdx(), endIdx());

  return (
    <div class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        <div ref={topPadRef} />
        <div ref={innerRef}>
          {visibleLines().map((line, localI) => {
            const i = startIdx() + localI;
            if (line === RUN_SEPARATOR) return <div class="log-separator" data-idx={i} />;
            return <span class="log-line" data-idx={i} ref={(el) => { el.replaceWith(renderLine(line)); }} />;
          })}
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
