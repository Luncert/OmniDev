import { Component, createSignal, createEffect } from "solid-js";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi } from "../ansi";

interface Props {
  lines: string[];
}

function renderLine(line: string): HTMLElement {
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
  const [autoScroll, setAutoScroll] = createSignal(true);

  createEffect(() => {
    void props.lines.length;
    if (autoScroll() && containerRef) {
      containerRef.scrollTop = containerRef.scrollHeight;
    }
  });

  function onScroll() {
    if (!containerRef) return;
    const { scrollTop, scrollHeight, clientHeight } = containerRef;
    const atBottom = scrollHeight - scrollTop - clientHeight < 4;
    setAutoScroll(atBottom);
  }

  return (
    <div class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        {props.lines.map((line, i) =>
          line === RUN_SEPARATOR
            ? <div class="log-separator" data-idx={i} />
            : <span class="log-line" data-idx={i} ref={(el) => { el.replaceWith(renderLine(line)); }} />
        )}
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
