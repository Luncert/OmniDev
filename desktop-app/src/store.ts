import { createStore, produce } from "solid-js/store";

export type ServiceState = "running" | "stopped" | "crashed";

export interface StateHistoryEntry {
  timestamp: number;
  event: "started" | "stopped" | "crashed";
  duration?: number;
  command?: string;
}

export interface Service {
  id: string;
  command: string;
  state: ServiceState;
  startedAt: number;
  crashCount: number;
  history: StateHistoryEntry[];
  lines: string[];
}

export interface Pane {
  id: string;
  serviceId: string | null;
}

export interface Tab {
  id: string;
  name: string;
  panes: Pane[];
  page: number;
}

export type ConnectionStatus = "connected" | "disconnected" | "reconnecting";

interface AppState {
  tabs: Tab[];
  activeTabId: string;
  services: Record<string, Service>;
  connectionStatus: ConnectionStatus;
}

const DEFAULT_TAB_ID = "default";

const [state, setState] = createStore<AppState>({
  tabs: [{ id: DEFAULT_TAB_ID, name: "Default", panes: [{ id: "pane-0", serviceId: null }], page: 0 }],
  activeTabId: DEFAULT_TAB_ID,
  services: {},
  connectionStatus: "disconnected",
});

export { state };

export const RUN_SEPARATOR = "\x00__RUN_SEPARATOR__\x00";

export function setConnectionStatus(status: ConnectionStatus) {
  setState("connectionStatus", status);
}

export function handleReset() {
  setState(
    produce((s) => {
      s.services = {};
      // Unbind all panes — they'll be rebound when snapshot arrives
      for (const tab of s.tabs) {
        for (const pane of tab.panes) {
          pane.serviceId = null;
        }
      }
      // Keep only one pane per tab
      for (const tab of s.tabs) {
        tab.panes = [{ id: crypto.randomUUID(), serviceId: null }];
        tab.page = 0;
      }
    })
  );
}

export function handleSnapshotEvent(serviceId: string, newState: ServiceState, timestamp: number, command?: string) {
  setState(
    produce((s) => {
      if (!s.services[serviceId]) {
        s.services[serviceId] = {
          id: serviceId,
          command: command ?? "",
          state: newState,
          startedAt: timestamp,
          crashCount: 0,
          history: [{ timestamp, event: newState === "running" ? "started" : newState === "stopped" ? "stopped" : "crashed", command }],
          lines: [],
        };
        ensurePaneForService(s, serviceId);
      } else {
        const svc = s.services[serviceId];
        svc.state = newState;
        svc.startedAt = timestamp;
        if (command) svc.command = command;
      }
    })
  );
}

export function handleStateEvent(serviceId: string, newState: ServiceState, timestamp: number, command?: string) {
  setState(
    produce((s) => {
      if (!s.services[serviceId]) {
        s.services[serviceId] = {
          id: serviceId,
          command: command ?? "",
          state: newState,
          startedAt: timestamp,
          crashCount: 0,
          history: [],
          lines: [],
        };
        ensurePaneForService(s, serviceId);
      }

      const svc = s.services[serviceId];
      if (command) svc.command = command;

      // insert separator when restarting (service already existed)
      if (newState === "running" && svc.lines.length > 0) {
        svc.lines.push(RUN_SEPARATOR);
      }

      svc.state = newState;

      if (newState === "crashed") svc.crashCount += 1;

      const lastEntry = svc.history[0];
      const duration = lastEntry ? timestamp - lastEntry.timestamp : undefined;

      const eventName =
        newState === "running" ? "started" : newState === "stopped" ? "stopped" : "crashed";
      svc.history.unshift({
        timestamp,
        event: eventName,
        duration,
        command: eventName === "started" ? (command ?? svc.command) || undefined : undefined,
      });

      if (newState === "running") svc.startedAt = timestamp;
    })
  );
}

export function handleLogEvent(serviceId: string, line: string) {
  setState(
    produce((s) => {
      if (!s.services[serviceId]) {
        s.services[serviceId] = {
          id: serviceId,
          command: "",
          state: "running",
          startedAt: Date.now(),
          crashCount: 0,
          history: [{ timestamp: Date.now(), event: "started" }],
          lines: [],
        };
        ensurePaneForService(s, serviceId);
      }
      const svc = s.services[serviceId];
      svc.lines.push(line);
      if (svc.lines.length > 10000) svc.lines.shift();
    })
  );
}

export function handleCreateTab(name: string) {
  setState(
    produce((s) => {
      const id = crypto.randomUUID();
      s.tabs.push({ id, name, panes: [{ id: crypto.randomUUID(), serviceId: null }], page: 0 });
      s.activeTabId = id;
    })
  );
}

export function handleSplitPane(paneId: string, _direction: "horizontal" | "vertical") {
  setState(
    produce((s) => {
      for (const tab of s.tabs) {
        const idx = tab.panes.findIndex((p) => p.id === paneId);
        if (idx !== -1) {
          tab.panes.splice(idx + 1, 0, { id: crypto.randomUUID(), serviceId: null });
          break;
        }
      }
    })
  );
}

export function handleBindPane(paneId: string, serviceId: string) {
  setState(
    produce((s) => {
      for (const tab of s.tabs) {
        const pane = tab.panes.find((p) => p.id === paneId);
        if (pane) {
          pane.serviceId = serviceId;
          break;
        }
      }
    })
  );
}

export function removePane(paneId: string) {
  setState(
    produce((s) => {
      for (const tab of s.tabs) {
        const idx = tab.panes.findIndex((p) => p.id === paneId);
        if (idx !== -1 && tab.panes.length > 1) {
          tab.panes.splice(idx, 1);
          break;
        }
      }
    })
  );
}

export function setActiveTab(tabId: string) {
  setState("activeTabId", tabId);
}

export function setTabPage(tabId: string, page: number) {
  setState(
    produce((s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      if (tab) tab.page = page;
    })
  );
}

function ensurePaneForService(s: AppState, serviceId: string) {
  // find active tab
  const tab = s.tabs.find((t) => t.id === s.activeTabId) ?? s.tabs[0];
  if (!tab) return;

  // bind an unbound pane if available
  const unbound = tab.panes.find((p) => !p.serviceId);
  if (unbound) {
    unbound.serviceId = serviceId;
    return;
  }

  // otherwise add a new pane
  tab.panes.push({ id: crypto.randomUUID(), serviceId });
}
