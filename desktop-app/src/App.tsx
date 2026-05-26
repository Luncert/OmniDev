import { Component, For, Show, onMount, onCleanup, createSignal } from "solid-js";
import { state, setActiveTab, setTabPage, removePane } from "./store";
import { startEventListener } from "./events";
import PaneView from "./components/PaneView";
import "./App.css";

const MIN_PANE_W = 280;
const MIN_PANE_H = 200;

const App: Component = () => {
  let gridRef: HTMLDivElement | undefined;
  const [gridLayout, setGridLayout] = createSignal({ cols: 0, rows: 0 });

  onMount(() => {
    startEventListener();
    if (!gridRef) return;

    const measure = () => {
      const w = gridRef!.clientWidth;
      const h = gridRef!.clientHeight;
      const cols = Math.max(1, Math.floor(w / MIN_PANE_W));
      const rows = Math.max(1, Math.floor(h / MIN_PANE_H));
      const prev = gridLayout();
      if (cols !== prev.cols || rows !== prev.rows) setGridLayout({ cols, rows });
    };

    measure(); // read immediately on mount
    const ro = new ResizeObserver(measure);
    ro.observe(gridRef);
    onCleanup(() => ro.disconnect());
  });

  const activeTab = () => state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];

  const perPage = () => {
    const { cols, rows } = gridLayout();
    return cols > 0 && rows > 0 ? cols * rows : null;
  };

  const totalPages = () => {
    const pp = perPage();
    const tab = activeTab();
    if (!pp || !tab || tab.panes.length === 0) return 1;
    return Math.ceil(tab.panes.length / pp);
  };

  const currentPage = () => {
    const tab = activeTab();
    if (!tab) return 0;
    return Math.min(tab.page, totalPages() - 1);
  };

  const pagePanes = () => {
    const pp = perPage();
    const tab = activeTab();
    if (!pp || !tab) return [];
    const start = currentPage() * pp;
    return tab.panes.slice(start, start + pp);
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
          "grid-template-columns": `repeat(${Math.max(1, gridLayout().cols)}, 1fr)`,
          "grid-template-rows": `repeat(${Math.max(1, gridLayout().rows)}, 1fr)`,
        }}
      >
        <Show
          when={activeTab() && activeTab()!.panes.length > 0}
          fallback={<div class="empty-state">Waiting for Claude Code to start services…</div>}
        >
          <For each={perPage() ? pagePanes() : activeTab()!.panes}>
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
