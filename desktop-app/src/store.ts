import { createStore, produce } from "solid-js/store";
import { emit } from "@tauri-apps/api/event";

export type ServiceState = "running" | "stopped" | "crashed";

export interface StateHistoryEntry {
  timestamp: number;
  event: "started" | "stopped" | "crashed";
  duration?: number;
  command?: string;
}

export interface Service {
  id: string;
  instanceId: string;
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

export function resetState() {
  setState(
    produce((s) => {
      s.tabs = [{ id: DEFAULT_TAB_ID, name: "Default", panes: [{ id: crypto.randomUUID(), serviceId: null }], page: 0 }];
      s.activeTabId = DEFAULT_TAB_ID;
      s.services = {};
    })
  );
}



export function setConnectionStatus(status: ConnectionStatus) {
  setState("connectionStatus", status);
}

export function handleReset(instanceId: string) {
  setState(
    produce((s) => {
      // collect serviceIds belonging to this instance
      const ownIds = new Set(
        Object.values(s.services)
          .filter((svc) => svc.instanceId === instanceId)
          .map((svc) => svc.id)
      );
      // remove their services
      for (const id of ownIds) delete s.services[id];
      // unbind panes that were showing those services; remove if tab has other panes
      for (const tab of s.tabs) {
        tab.panes = tab.panes.filter((p) => {
          if (p.serviceId && ownIds.has(p.serviceId)) return false;
          return true;
        });
        // ensure every tab keeps at least one pane
        if (tab.panes.length === 0) {
          tab.panes = [{ id: crypto.randomUUID(), serviceId: null }];
          tab.page = 0;
        }
      }
    })
  );
}

export function handleSnapshotEvent(serviceId: string, newState: ServiceState, timestamp: number, command?: string, instanceId = "") {
  setState(
    produce((s) => {
      if (!s.services[serviceId]) {
        s.services[serviceId] = {
          id: serviceId,
          instanceId,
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
        svc.instanceId = instanceId;
        if (command) svc.command = command;
      }
    })
  );
}

export function handleStateEvent(serviceId: string, newState: ServiceState, timestamp: number, command?: string, instanceId = "") {
  setState(
    produce((s) => {
      if (!s.services[serviceId]) {
        s.services[serviceId] = {
          id: serviceId,
          instanceId,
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

      // clear logs when restarting
      if (newState === "running") {
        svc.lines = [];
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

export function handleLogEvent(serviceId: string, line: string, instanceId = "") {
  setState(
    produce((s) => {
      if (!s.services[serviceId]) {
        s.services[serviceId] = {
          id: serviceId,
          instanceId,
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

export function handleEnsureTab(tabName: string, serviceId: string) {
  setState(
    produce((s) => {
      // already bound somewhere — nothing to do
      if (s.tabs.some((t) => t.panes.some((p) => p.serviceId === serviceId))) return;

      let tab = s.tabs.find((t) => t.name === tabName);
      if (!tab) {
        const id = crypto.randomUUID();
        s.tabs.push({ id, name: tabName, panes: [{ id: crypto.randomUUID(), serviceId: null }], page: 0 });
        s.activeTabId = id;
        tab = s.tabs[s.tabs.length - 1];
      }
      // pre-bind an unbound pane in this tab, or add one
      const unbound = tab.panes.find((p) => !p.serviceId);
      if (unbound) {
        unbound.serviceId = serviceId;
      } else {
        tab.panes.push({ id: crypto.randomUUID(), serviceId });
      }
    })
  );
}

export function handleCreateTab(name: string) {
  setState(
    produce((s) => {
      const existing = s.tabs.find((t) => t.name === name);
      if (existing) {
        s.activeTabId = existing.id;
        return;
      }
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
        if (idx !== -1) {
          tab.panes.splice(idx, 1);
          if (tab.panes.length === 0) {
            tab.panes.push({ id: crypto.randomUUID(), serviceId: null });
            tab.page = 0;
          }
          break;
        }
      }
    })
  );
  emit("omnidev://remove-pane", paneId).catch(() => {});
}

export function removeTab(tabId: string) {
  setState(
    produce((s) => {
      const idx = s.tabs.findIndex((t) => t.id === tabId);
      if (idx === -1 || s.tabs.length <= 1) return;
      s.tabs.splice(idx, 1);
      if (s.activeTabId === tabId) {
        s.activeTabId = s.tabs[Math.max(0, idx - 1)].id;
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
  // skip if any pane in any tab already shows this service
  if (s.tabs.some((t) => t.panes.some((p) => p.serviceId === serviceId))) return;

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
