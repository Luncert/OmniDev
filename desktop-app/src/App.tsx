import { Component, For, Show, onMount, onCleanup, createSignal, createEffect } from "solid-js";
import { state, setActiveTab, setTabPage, removePane } from "./store";
import { startEventListener } from "./events";
import PaneView from "./components/PaneView";
import "./App.css";

const MIN_PANE_W = 480;
const MIN_PANE_H = 300;

const App: Component = () => {
  let gridRef: HTMLDivElement | undefined;
  const [gridSize, setGridSize] = createSignal({ w: 0, h: 0 });
  const [gridLayout, setGridLayout] = createSignal({ cols: 1, rows: 1 });

  // recompute layout whenever container size OR pane count changes
  createEffect(() => {
    const { w, h } = gridSize();
    if (w === 0 || h === 0) return;
    const paneCount = activeTab()?.panes.length ?? 1;
    const maxCols = Math.max(1, Math.floor(w / MIN_PANE_W));
    const maxRows = Math.max(1, Math.floor(h / MIN_PANE_H));
    const cols = Math.min(paneCount, maxCols);
    const rows = Math.min(Math.ceil(paneCount / cols), maxRows);
    const prev = gridLayout();
    if (cols !== prev.cols || rows !== prev.rows) setGridLayout({ cols, rows });
  });

  onMount(() => {
    startEventListener();
    if (!gridRef) return;

    const measure = () => {
      const w = gridRef!.clientWidth;
      const h = gridRef!.clientHeight;
      const prev = gridSize();
      if (w !== prev.w || h !== prev.h) setGridSize({ w, h });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(gridRef);
    onCleanup(() => ro.disconnect());
  });

  const activeTab = () => state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];

  const perPage = () => gridLayout().cols * gridLayout().rows;

  const totalPages = () => {
    const tab = activeTab();
    if (!tab || tab.panes.length === 0) return 1;
    return Math.ceil(tab.panes.length / perPage());
  };

  const currentPage = () => {
    const tab = activeTab();
    if (!tab) return 0;
    return Math.min(tab.page, totalPages() - 1);
  };

  const pagePanes = () => {
    const tab = activeTab();
    if (!tab) return [];
    const start = currentPage() * perPage();
    return tab.panes.slice(start, start + perPage());
  };

  return (
    <div class="app">
      <header class="tab-bar">
        <div class="tabs">
          <For each={state.tabs}>
            {(tab) => (
              <button
                class={`tab ${tab.id === state.activeTabId ? "tab--active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.name.length > 20 ? tab.name.slice(0, 20) + "…" : tab.name}
              </button>
            )}
          </For>
        </div>
        <div class={`connection-status connection-status--${state.connectionStatus}`}>
          <span class="connection-dot" />
          <Show when={state.connectionStatus !== "connected"}>
            <span class="connection-label">
              {state.connectionStatus === "disconnected" ? "CLI Tool offline" : "Reconnecting…"}
            </span>
          </Show>
        </div>
      </header>

      <Show when={totalPages() > 1}>
        <div class="page-bar">
          <button
            class="page-bar-btn"
            disabled={currentPage() === 0}
            onClick={() => setTabPage(activeTab()!.id, currentPage() - 1)}
          >
            ‹
          </button>
          <span>{currentPage() + 1} / {totalPages()}</span>
          <button
            class="page-bar-btn"
            disabled={currentPage() >= totalPages() - 1}
            onClick={() => setTabPage(activeTab()!.id, currentPage() + 1)}
          >
            ›
          </button>
        </div>
      </Show>

      <div
        ref={gridRef}
        class="pane-grid"
        style={{
          "grid-template-columns": `repeat(${gridLayout().cols}, 1fr)`,
          "grid-template-rows": `repeat(${gridLayout().rows}, 1fr)`,
        }}
      >
        <Show
          when={activeTab() && activeTab()!.panes.length > 0}
          fallback={<div class="empty-state">Waiting for Claude Code to start services…</div>}
        >
          <For each={pagePanes()}>
            {(pane) => (
              <PaneView
                paneId={pane.id}
                serviceId={pane.serviceId}
                pagePaneCount={pagePanes().length}
                onRemove={() => removePane(pane.id)}
              />
            )}
          </For>
        </Show>
      </div>
    </div>
  );
};

export default App;
