import { Component, createSignal, createEffect } from "solid-js";
import { RUN_SEPARATOR } from "../store";

interface Props {
  lines: string[];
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
    if (!atBottom) setAutoScroll(false);
  }

  return (
    <div class="log-renderer-wrap">
      <div ref={containerRef} class="log-renderer" onScroll={onScroll}>
        {props.lines.map((line, i) =>
          line === RUN_SEPARATOR
            ? <div class="log-separator" data-idx={i} />
            : <div class="log-line" data-idx={i}>{line}</div>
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
