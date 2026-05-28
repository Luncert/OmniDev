import { Component, For, Show, onMount, onCleanup, createSignal, createEffect } from "solid-js";
import { state, setActiveTab, setTabPage, removePane, removeTab } from "./store";
import { startEventListener } from "./events";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { calcMaxCols, calcMaxRows, calcPerPage, calcCols, calcRows, pagesDistribution } from "./layout";
import PaneView from "./components/PaneView";
import "./App.css";

const App: Component = () => {
  let gridRef: HTMLDivElement | undefined;
  const [gridSize, setGridSize] = createSignal({ w: 0, h: 0 });
  const scrollStates = new Map<string, { scrollTop: number; autoScroll: boolean }>();

  onMount(() => {
    startEventListener();

    // Listen for tray click → activate tab
    listen<string>("omnidev://activate-tab", (e) => setActiveTab(e.payload));

    // Restore saved zoom
    const savedZoom = parseFloat(localStorage.getItem("omnidev.zoom") ?? "1");
    invoke("set_zoom", { factor: savedZoom });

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

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey && !e.altKey) {
        if (e.code === "Equal" || e.code === "Minus") {
          e.preventDefault();
          const current = parseFloat(localStorage.getItem("omnidev.zoom") ?? "1");
          const next = e.code === "Equal"
            ? Math.min(2.0, Math.round((current + 0.1) * 10) / 10)
            : Math.max(0.5, Math.round((current - 0.1) * 10) / 10);
          localStorage.setItem("omnidev.zoom", String(next));
          invoke("set_zoom", { factor: next });
          return;
        }
      }
      const codeDigit = e.code.startsWith("Digit") ? parseInt(e.code[5]) - 1 : -1;
      if (codeDigit === -1) return;
      if (e.metaKey && !e.altKey) {
        // Cmd+N: switch page (0-indexed)
        const tab = activeTab();
        if (tab && codeDigit < totalPages()) {
          e.preventDefault();
          setTabPage(tab.id, codeDigit);
        }
      } else if (e.altKey && !e.metaKey) {
        // Option+N: switch to Nth tab (1-indexed)
        const target = state.tabs[codeDigit];
        if (target) {
          e.preventDefault();
          setActiveTab(target.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      ro.disconnect();
      window.removeEventListener("keydown", onKeyDown);
    });
  });

  // Sync tray menu whenever tabs or service states change.
  // Explicitly read every service's state so SolidJS tracks all of them.
  createEffect(() => {
    void Object.values(state.services).map((s) => s.state);
    const tabs = state.tabs.map((tab) => ({
      id: tab.id,
      name: tab.name,
      panes: tab.panes
        .filter((p) => p.serviceId !== null)
        .map((p) => ({
          service_id: p.serviceId!,
          state: state.services[p.serviceId!]?.state ?? "stopped",
        })),
    }));
    invoke("update_tray", { tabs }).catch(() => {});
  });

  const activeTab = () => state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];

  // maxCols: max columns the window can fit (used for perPage calculation)
  const maxCols = () => calcMaxCols(gridSize().w);

  // maxRows: max rows that fit vertically
  const maxRows = () => calcMaxRows(gridSize().h);

  const perPage = () => calcPerPage(maxCols(), maxRows());

  // cols: columns for the current page — capped by actual panes on this page
  const cols = () => calcCols(pagePanes().length || (activeTab()?.panes.length ?? 1), maxCols());

  const totalPages = () => {
    const tab = activeTab();
    if (!tab || tab.panes.length === 0) return 1;
    return pagesDistribution(tab.panes.length, perPage(), maxCols()).length;
  };

  const currentPage = () => {
    const tab = activeTab();
    if (!tab) return 0;
    return Math.min(tab.page, totalPages() - 1);
  };

  const pagePanes = () => {
    const tab = activeTab();
    if (!tab) return [];
    const dist = pagesDistribution(tab.panes.length, perPage(), maxCols());
    let start = 0;
    for (let i = 0; i < currentPage(); i++) start += dist[i] ?? 0;
    const count = dist[currentPage()] ?? 0;
    return tab.panes.slice(start, start + count);
  };

  // rows for the current page: actual pane count on this page, capped by maxRows
  const rows = () => calcRows(pagePanes().length, cols(), maxRows());

  return (
    <div class="app">
      <header class="tab-bar">
        <div class="tabs">
          <For each={state.tabs}>
            {(tab) => (
              <div class={`tab ${tab.id === state.activeTabId ? "tab--active" : ""}`}>
                <span class="tab-name" onClick={() => setActiveTab(tab.id)}>
                  {tab.name.length > 20 ? tab.name.slice(0, 20) + "…" : tab.name}
                </span>
                <Show when={state.tabs.length > 1}>
                  <button
                    class="tab-close"
                    onClick={(e) => { e.stopPropagation(); removeTab(tab.id); }}
                    title="Close tab"
                  >✕</button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </header>

      <Show when={totalPages() > 1}>
        <div class="page-bar">
          <For each={Array.from({ length: totalPages() }, (_, i) => i)}>
            {(i) => (
              <button
                class={`page-bar-btn ${i === currentPage() ? "page-bar-btn--active" : ""}`}
                onClick={() => setTabPage(activeTab()!.id, i)}
              >
                {i + 1}
              </button>
            )}
          </For>
        </div>
      </Show>

      <div
        ref={gridRef}
        class="pane-grid"
        style={{
          "grid-template-columns": `repeat(${cols()}, 1fr)`,
          "grid-template-rows": `repeat(${rows()}, 1fr)`,
        }}
      >
        <Show
          when={activeTab() && activeTab()!.panes.length > 0}
          fallback={<div class="empty-state">Waiting for AI to start processes…</div>}
        >
          <For each={pagePanes()}>
            {(pane) => (
              <PaneView
                paneId={pane.id}
                serviceId={pane.serviceId}
                isOnlyPane={pagePanes().length === 1}
                onRemove={() => removePane(pane.id)}
                initialScrollTop={scrollStates.get(pane.id)?.scrollTop}
                initialAutoScroll={scrollStates.get(pane.id)?.autoScroll}
                onScrollChange={(scrollTop, autoScroll) => scrollStates.set(pane.id, { scrollTop, autoScroll })}
              />
            )}
          </For>
        </Show>
      </div>
    </div>
  );
};

export default App;
