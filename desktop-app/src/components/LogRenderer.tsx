import { Component, createSignal, createEffect, onMount, onCleanup, For, untrack } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RUN_SEPARATOR } from "../store";
import { parseAnsi } from "../ansi";
import { computeWindow } from "../virtualWindow";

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

const LogRenderer: Component<Props> = (props) => {
  let wrapRef: HTMLDivElement | undefined;
  let containerRef: HTMLDivElement | undefined;

  const [autoScroll, setAutoScroll] = createSignal(props.initialAutoScroll ?? true);
  const [scrollTop, setScrollTop] = createSignal(props.initialScrollTop ?? 0);
  const [clientHeight, setClientHeight] = createSignal(300);

  let programmingScroll = false;

  function scrollToBottom() {
    if (!containerRef) return;
    programmingScroll = true;
    containerRef.scrollTop = containerRef.scrollHeight;
    setTimeout(() => { programmingScroll = false; }, 0);
  }

  // Expose API to parent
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

    // Restore non-bottom scroll position after first layout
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
    </div>
  );
};

export default LogRenderer;
