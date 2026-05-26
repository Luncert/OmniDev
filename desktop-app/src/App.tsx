import { Component, For, Show, onMount } from "solid-js";
import { state, setActiveTab, removePane } from "./store";
import { startEventListener } from "./events";
import PaneView from "./components/PaneView";
import "./App.css";

const App: Component = () => {
  onMount(() => {
    startEventListener();
  });

  const activeTab = () => state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];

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

      <div class="pane-grid">
        <Show
          when={activeTab() && activeTab()!.panes.length > 0}
          fallback={<div class="empty-state">Waiting for Claude Code to start services…</div>}
        >
          <For each={activeTab()!.panes}>
            {(pane) => (
              <PaneView
                paneId={pane.id}
                serviceId={pane.serviceId}
                paneCount={activeTab()!.panes.length}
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
