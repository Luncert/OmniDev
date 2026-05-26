import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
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

  // Flag to suppress onScroll reactions to our own programmatic scrolls.
  let programmingScroll = false;

  function scrollToBottom() {
    if (!containerRef) return;
    programmingScroll = true;
    containerRef.scrollTop = containerRef.scrollHeight;
    // reset flag after the scroll event fires (next task, not microtask)
    setTimeout(() => { programmingScroll = false; }, 0);
  }

  const win = () => computeWindow({
    scrollTop: scrollTop(),
    clientHeight: clientHeight(),
    lineCount: props.lines.length,
  });

  // Auto-scroll when new lines arrive — tracks only line count.
  createEffect(() => {
    void props.lines.length;
    if (untrack(autoScroll)) {
      // rAF: wait for Solid DOM update + browser layout before reading scrollHeight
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
    onCleanup(() => ro.disconnect());
  });

  function onScroll() {
    if (!containerRef || programmingScroll) return;
    const st = containerRef.scrollTop;
    const sh = containerRef.scrollHeight;
    const ch = containerRef.clientHeight;
    const atBottom = sh - st - ch < 4;
    if (atBottom) {
      // Pin signal to max and mark auto-scroll on. Ignore further momentum
      // events once already at bottom to suppress Mac inertia jitter.
      if (!autoScroll()) {
        setAutoScroll(true);
        setScrollTop(sh - ch);
      }
    } else {
      if (autoScroll()) setAutoScroll(false);
      setScrollTop(st);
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
              return (
                <div class="log-line" data-idx={i()}>
                  <For each={spans}>
                    {(span) => {
                      const style: Record<string, string> = {};
                      if (span.fg) style.color = span.fg;
                      if (span.bg) style["background-color"] = span.bg;
                      if (span.bold) style["font-weight"] = "bold";
                      if (span.dim) style.opacity = "0.6";
                      if (span.url) {
                        return (
                          <span
                            style={style}
                            class="log-url"
                            onClick={(e) => { if (e.metaKey) { e.preventDefault(); void openUrl(span.url!); } }}
                          >
                            {span.text}
                          </span>
                        );
                      }
                      return <span style={style}>{span.text}</span>;
                    }}
                  </For>
                </div>
              );
            }}
          </For>
        </div>
        <div style={{ height: `${win().bottomPadHeight}px` }} />
      </div>
      {!autoScroll() && (
        <button
          class="jump-to-bottom"
          onClick={() => {
            setAutoScroll(true);
            scrollToBottom();
          }}
        >
          ↓ Jump to bottom
        </button>
      )}
    </div>
  );
};

export default LogRenderer;
