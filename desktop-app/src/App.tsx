import { Component, For, Show, onMount, onCleanup, createSignal, createEffect } from "solid-js";
import { state, setActiveTab, setTabPage, removePane } from "./store";
import { startEventListener } from "./events";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import PaneView from "./components/PaneView";
import "./App.css";

const MIN_PANE_W = 480;
const MIN_PANE_H = 300;

const App: Component = () => {
  let gridRef: HTMLDivElement | undefined;
  const [gridSize, setGridSize] = createSignal({ w: 0, h: 0 });

  onMount(() => {
    startEventListener();

    // Listen for tray click → activate tab
    listen<string>("omnidev://activate-tab", (e) => setActiveTab(e.payload));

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
      const digit = e.key >= "1" && e.key <= "9" ? parseInt(e.key) - 1 : -1;
      if (digit === -1) return;
      if (e.metaKey && !e.altKey) {
        // Cmd+N: switch page (0-indexed)
        const tab = activeTab();
        if (tab && digit < totalPages()) {
          e.preventDefault();
          setTabPage(tab.id, digit);
        }
      } else if (e.altKey && !e.metaKey) {
        // Option+N: switch to tab whose name is N
        const target = state.tabs.find((t) => t.name === String(digit + 1));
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

  // Sync tray menu whenever tabs or service states change
  createEffect(() => {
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

  // cols: how many columns fit in the window (capped by total pane count)
  const cols = () => {
    const { w } = gridSize();
    if (w === 0) return 1;
    const total = activeTab()?.panes.length ?? 1;
    return Math.min(total, Math.max(1, Math.floor(w / MIN_PANE_W)));
  };

  // max rows that fit vertically
  const maxRows = () => {
    const { h } = gridSize();
    if (h === 0) return 1;
    return Math.max(1, Math.floor(h / MIN_PANE_H));
  };

  const perPage = () => cols() * maxRows();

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

  // rows for the current page: actual pane count on this page, capped by maxRows
  const rows = () => Math.min(Math.ceil(pagePanes().length / cols()), maxRows());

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
