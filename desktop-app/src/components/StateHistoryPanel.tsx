import { Component, For, onMount } from "solid-js";
import { StateHistoryEntry } from "../store";

interface Props {
  command: string;
  history: StateHistoryEntry[];
  onClose: () => void;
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
    <div class="history-panel">
      <div class="history-panel-header">
        <span>State History</span>
        <button class="history-close" onClick={props.onClose}>✕</button>
      </div>
      <div class="history-command">
        <span class="history-command-label">$</span>
        <code class="history-command-text">{props.command || "—"}</code>
      </div>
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
              <tr>
                <td>{formatTs(entry.timestamp)}</td>
                <td>{entry.event}</td>
                <td>{formatDuration(entry.duration)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
};

export default StateHistoryPanel;
