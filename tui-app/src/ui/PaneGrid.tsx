import { For, createMemo, Show } from "solid-js"
import { store, setTabPage } from "../store"
import { LogPane } from "./LogPane"
import type { ScrollBoxRenderable } from "@opentui/core"

// TUI terminal: fixed 4 panes per page (2 cols × 2 rows)
const PANES_PER_PAGE = 4
const MAX_COLS = 2

function pagesDistribution(total: number, perPage: number, maxCols: number): number[] {
  if (total === 0) return []
  const pages: number[] = []
  let rem = total
  while (rem > 0) {
    if (rem <= perPage) {
      const orphan = rem % maxCols
      if (orphan > 0 && rem > maxCols) {
        pages.push(rem - orphan)
        rem = orphan
      } else {
        pages.push(rem)
        rem = 0
      }
    } else {
      pages.push(perPage)
      rem -= perPage
    }
  }
  return pages
}

interface PaneGridProps {
  focusedPaneId: string
  onFocusPane: (id: string) => void
  onScrollboxReady: (paneId: string, sb: ScrollBoxRenderable) => void
}

export function PaneGrid(props: PaneGridProps) {
  const activeTab = () => store.tabs.find((t) => t.id === store.activeTabId)

  const dist = createMemo(() => pagesDistribution(activeTab()?.panes.length ?? 0, PANES_PER_PAGE, MAX_COLS))
  const totalPages = () => dist().length || 1
  const currentPage = () => Math.min(activeTab()?.page ?? 0, totalPages() - 1)

  const pagePanes = createMemo(() => {
    const tab = activeTab()
    if (!tab) return []
    const d = dist()
    let start = 0
    for (let i = 0; i < currentPage(); i++) start += d[i] ?? 0
    const count = d[currentPage()] ?? 0
    return tab.panes.slice(start, start + count)
  })

  const cols = () => Math.min(pagePanes().length || 1, MAX_COLS)

  return (
    <box flexDirection="column" flexGrow={1} width="100%">
      <Show when={totalPages() > 1}>
        <box flexDirection="row" height={1} backgroundColor="#111111">
          <text fg="#555555"> page: </text>
          <For each={Array.from({ length: totalPages() }, (_, i) => i)}>
            {(i) => (
              <box
                paddingX={1}
                backgroundColor={i === currentPage() ? "#4a4a8a" : "#111111"}
                onClick={() => setTabPage(activeTab()!.id, i)}
              >
                <text fg={i === currentPage() ? "#ffffff" : "#555555"}>{String(i + 1)}</text>
              </box>
            )}
          </For>
        </box>
      </Show>
      <box flexDirection="row" flexGrow={1} width="100%">
        <For each={pagePanes()}>
          {(pane) => (
            <box
              flexGrow={1}
              flexBasis={`${Math.floor(100 / cols())}%`}
              flexDirection="column"
              borderStyle="single"
              borderColor={pane.id === props.focusedPaneId ? "#4a8a4a" : "#444444"}
            >
              <LogPane
                paneId={pane.id}
                serviceId={pane.serviceId}
                focused={pane.id === props.focusedPaneId}
                onScrollboxReady={(sb) => props.onScrollboxReady(pane.id, sb)}
              />
            </box>
          )}
        </For>
      </box>
    </box>
  )
}
