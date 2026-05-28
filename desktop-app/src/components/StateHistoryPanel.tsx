import { Component, For, onMount, Show } from "solid-js";
import { StateHistoryEntry } from "../store";

interface Props {
  history: StateHistoryEntry[];
  onClose: () => void;
  ref?: (el: HTMLDivElement) => void;
}

const StateHistoryPanel: Component<Props> = (props) => {
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") props.onClose();
  }

  onMount(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function formatTs(ts: number) {
    const d = new Date(ts);
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => n.toString().padStart(2, "0"))
      .join(":");
  }

  function formatDuration(ms?: number) {
    if (ms == null) return "—";
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600).toString().padStart(2, "0");
    const m = Math.floor((s % 3600) / 60).toString().padStart(2, "0");
    const sec = (s % 60).toString().padStart(2, "0");
    return `ran for ${h}:${m}:${sec}`;
  }

  return (
    <div class="history-panel" ref={props.ref}>
      <div class="history-panel-header">
        <span>State History</span>
        <button class="history-close" onClick={props.onClose}>✕</button>
      </div>
      <div class="history-panel-body">
        <table class="history-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Event</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.history}>
              {(entry) => (
                <>
                  <tr>
                    <td>{formatTs(entry.timestamp)}</td>
                    <td>{entry.event}</td>
                    <td>{formatDuration(entry.duration)}</td>
                  </tr>
                  <Show when={entry.event === "started" && entry.command}>
                    <tr class="history-command-row">
                      <td />
                      <td colspan="2">
                        <code class="history-entry-command">$ {entry.command}</code>
                      </td>
                    </tr>
                  </Show>
                </>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default StateHistoryPanel;
