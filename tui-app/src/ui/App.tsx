import { createSignal, createMemo } from "solid-js";
import { useKeyboard, useRenderer } from "@opentui/solid";
import { store, setStore, setTabPage } from "../store";
import { stopAll } from "../service-manager";
import { TabBar } from "./TabBar";
import { PaneGrid } from "./PaneGrid";
import type { ScrollBoxRenderable } from "@opentui/core";

const PANES_PER_PAGE = 4
const MAX_COLS = 2

function pagesDistribution(total: number, perPage: number, maxCols: number): number[] {
  if (total === 0) return []
  const pages: number[] = []
  let rem = total
  while (rem > 0) {
    if (rem <= perPage) {
      const orphan = rem % maxCols
      if (orphan > 0 && rem > maxCols) { pages.push(rem - orphan); rem = orphan }
      else { pages.push(rem); rem = 0 }
    } else { pages.push(perPage); rem -= perPage }
  }
  return pages
}

export function App() {
  const renderer = useRenderer();

  const activeTab = () => store.tabs.find((t) => t.id === store.activeTabId);
  const dist = createMemo(() => pagesDistribution(activeTab()?.panes.length ?? 0, PANES_PER_PAGE, MAX_COLS));
  const totalPages = () => dist().length || 1;
  const currentPage = () => Math.min(activeTab()?.page ?? 0, totalPages() - 1);

  const pagePanes = createMemo(() => {
    const tab = activeTab()
    if (!tab) return []
    const d = dist()
    let start = 0
    for (let i = 0; i < currentPage(); i++) start += d[i] ?? 0
    const count = d[currentPage()] ?? 0
    return tab.panes.slice(start, start + count)
  });

  const [focusedPaneId, setFocusedPaneId] = createSignal(pagePanes()[0]?.id ?? "");

  const scrollboxes = new Map<string, ScrollBoxRenderable>();

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") {
      stopAll();
      renderer.destroy();
      process.exit(0);
    }

    if (key.name === "q" && !key.ctrl) {
      stopAll();
      renderer.destroy();
      process.exit(0);
    }

    // y — copy focused pane output to clipboard (pbcopy, macOS)
    if (key.name === "y" && !key.ctrl) {
      const pane = pagePanes().find((p) => p.id === focusedPaneId());
      if (pane?.serviceId) {
        const svc = store.services[pane.serviceId];
        if (svc) {
          // strip ANSI/VT escape sequences
          const text = svc.lines
            .join("\n")
            .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "")
            .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
            .replace(/\x1b[@-_][0-?]*[ -/]*[@-~]/g, "")
            .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
          const proc = Bun.spawn(["pbcopy"], { stdin: "pipe" });
          proc.stdin.write(text);
          proc.stdin.end();
        }
      }
      return;
    }

    // G — jump to bottom and resume follow
    if (key.name === "g" && key.shift) {
      const sb = scrollboxes.get(focusedPaneId());
      if (sb) sb.scrollTo({ x: 0, y: sb.scrollHeight });
      return;
    }

    // Tab — switch tab
    if (key.name === "tab") {
      const idx = store.tabs.findIndex((t) => t.id === store.activeTabId);
      const next = store.tabs[(idx + 1) % store.tabs.length];
      if (next) {
        setStore("activeTabId", next.id);
        const firstPane = next.panes[0];
        if (firstPane) setFocusedPaneId(firstPane.id);
      }
      return;
    }

    // j / k — switch page within current tab
    if (!key.ctrl && !key.meta && (key.name === "j" || key.name === "k")) {
      const tab = activeTab();
      if (!tab) return;
      const delta = key.name === "j" ? -1 : 1;
      const next = Math.max(0, Math.min(totalPages() - 1, currentPage() + delta));
      if (next !== currentPage()) {
        setTabPage(tab.id, next);
        const newPanes = (() => {
          const d = dist(); let start = 0;
          for (let i = 0; i < next; i++) start += d[i] ?? 0;
          return tab.panes.slice(start, start + (d[next] ?? 0));
        })();
        const first = newPanes[0];
        if (first) setFocusedPaneId(first.id);
      }
      return;
    }

    // ← / → — switch pane within current page
    if (!key.ctrl && !key.meta && (key.name === "left" || key.name === "right")) {
      const panes = pagePanes();
      const idx = panes.findIndex((p) => p.id === focusedPaneId());
      const delta = key.name === "right" ? 1 : -1;
      const next = panes[idx + delta];
      if (next) setFocusedPaneId(next.id);
      return;
    }

    // ↑ / ↓ — scroll current pane
    if (key.name === "up") scrollboxes.get(focusedPaneId())?.scrollBy(-3);
    if (key.name === "down") scrollboxes.get(focusedPaneId())?.scrollBy(3);
  });

  return (
    <box flexDirection="column" width="100%" height="100%">
      <TabBar />
      <PaneGrid
        focusedPaneId={focusedPaneId()}
        onFocusPane={setFocusedPaneId}
        onScrollboxReady={(paneId, sb) => scrollboxes.set(paneId, sb)}
      />
      <box height={1} backgroundColor="#111111">
        <text fg="#555555"> q: quit | ←→: switch pane | j/k: switch page | Tab: switch tab | ↑↓: scroll | y: copy | G: follow</text>
      </box>
    </box>
  );
}
