import { render } from "solid-js/web";
import { createSignal } from "solid-js";
import LogRenderer from "../src/components/LogRenderer";
import "../src/App.css";

const [lines, setLines] = createSignal<string[]>([]);

render(
  () => (
    <div style={{ flex: "1", display: "flex", "flex-direction": "column", "min-height": "0" }}>
      <LogRenderer lines={lines()} />
    </div>
  ),
  document.getElementById("root")!
);

// Expose control API for Playwright
(window as any).__bench = {
  setLines: (newLines: string[]) => setLines(newLines),
  addLines: (newLines: string[]) => setLines((prev) => [...prev, ...newLines]),
  getLineCount: () => lines().length,
  clearLines: () => setLines([]),
};
