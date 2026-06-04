import { createStore, produce } from "solid-js/store"

export type ServiceState = "running" | "stopped" | "crashed"

export interface StateHistoryEntry {
  timestamp: number
  event: "started" | "stopped" | "crashed"
  duration?: number
  command?: string
}

export interface Service {
  id: string
  command: string
  state: ServiceState
  startedAt: number
  crashCount: number
  history: StateHistoryEntry[]
  lines: string[]
}

export interface Pane {
  id: string
  serviceId: string | null
}

export interface Tab {
  id: string
  name: string
  panes: Pane[]
  page: number
}

interface AppState {
  tabs: Tab[]
  activeTabId: string
  services: Record<string, Service>
}

const DEFAULT_TAB_ID = "default"

export const [store, setStore] = createStore<AppState>({
  tabs: [{ id: DEFAULT_TAB_ID, name: "default", panes: [{ id: "pane-1", serviceId: null }], page: 0 }],
  activeTabId: DEFAULT_TAB_ID,
  services: {},
})

export function ensureTab(name: string): string {
  const existing = store.tabs.find((t) => t.name === name)
  if (existing) return existing.id
  const id = `tab-${Date.now()}`
  setStore("tabs", (tabs) => [
    ...tabs,
    { id, name, panes: [{ id: `pane-${Date.now()}`, serviceId: null }], page: 0 },
  ])
  return id
}

export function setTabPage(tabId: string, page: number) {
  setStore(
    "tabs",
    produce((tabs) => {
      const tab = tabs.find((t) => t.id === tabId)
      if (tab) tab.page = page
    }),
  )
}

export function upsertService(id: string, command: string) {
  setStore(
    "services",
    produce((services) => {
      if (!services[id]) {
        services[id] = {
          id,
          command,
          state: "running",
          startedAt: Date.now(),
          crashCount: 0,
          history: [{ timestamp: Date.now(), event: "started", command }],
          lines: [],
        }
      } else {
        services[id]!.command = command
        services[id]!.state = "running"
        services[id]!.startedAt = Date.now()
        services[id]!.lines = []
        services[id]!.history.push({ timestamp: Date.now(), event: "started", command })
      }
    }),
  )
}

export function appendLine(id: string, line: string) {
  setStore(
    "services",
    id,
    "lines",
    (lines) => {
      const next = [...lines, line]
      return next.length > 10000 ? next.slice(next.length - 10000) : next
    },
  )
}

export function setServiceState(id: string, state: ServiceState, exitCode?: number) {
  setStore(
    "services",
    produce((services) => {
      const svc = services[id]
      if (!svc) return
      const prev = svc.state
      svc.state = state
      const duration = Date.now() - svc.startedAt
      if (state === "crashed") {
        svc.crashCount++
        svc.history.push({ timestamp: Date.now(), event: "crashed", duration })
      } else if (state === "stopped" && prev === "running") {
        svc.history.push({ timestamp: Date.now(), event: "stopped", duration })
      }
    }),
  )
}

export function bindPaneToService(paneId: string, serviceId: string) {
  setStore(
    "tabs",
    (tabs) =>
      tabs.map((tab) => ({
        ...tab,
        panes: tab.panes.map((pane) =>
          pane.id === paneId ? { ...pane, serviceId } : pane,
        ),
      })),
  )
}

export function splitPane(paneId: string, _direction: string) {
  const newPaneId = `pane-${Date.now()}`
  setStore(
    "tabs",
    (tabs) =>
      tabs.map((tab) => {
        const idx = tab.panes.findIndex((p) => p.id === paneId)
        if (idx === -1) return tab
        const newPanes = [...tab.panes]
        newPanes.splice(idx + 1, 0, { id: newPaneId, serviceId: null })
        return { ...tab, panes: newPanes }
      }),
  )
  return newPaneId
}

export function setServiceTab(serviceId: string, tabName: string) {
  // skip if this service is already bound to any pane
  if (store.tabs.some((t) => t.panes.some((p) => p.serviceId === serviceId))) return
  const tab = store.tabs.find((t) => t.name === tabName)
  if (!tab) return
  const emptyPane = tab.panes.find((p) => p.serviceId === null)
  if (emptyPane) {
    bindPaneToService(emptyPane.id, serviceId)
  } else {
    // All panes occupied — add a new one and bind to it
    const newPaneId = `pane-${Date.now()}`
    setStore("tabs", (tabs) =>
      tabs.map((t) =>
        t.id === tab.id
          ? { ...t, panes: [...t.panes, { id: newPaneId, serviceId }] }
          : t,
      ),
    )
  }
}
