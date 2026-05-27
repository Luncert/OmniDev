import { listen } from "@tauri-apps/api/event";
import {
  handleStateEvent,
  handleSnapshotEvent,
  handleLogEvent,
  handleCreateTab,
  handleSplitPane,
  handleBindPane,
  handleEnsureTab,
  handleReset,
  setConnectionStatus,
} from "./store";

interface OmniDevEvent {
  type: string;
  instanceId?: string;
  serviceId?: string;
  line?: string;
  state?: "running" | "stopped" | "crashed";
  timestamp?: number;
  command?: string;
  snapshot?: boolean;
  name?: string;
  paneId?: string;
  direction?: "horizontal" | "vertical";
}

export function dispatchEvent(data: OmniDevEvent) {
  switch (data.type) {
    case "reset":
      if (data.instanceId) handleReset(data.instanceId);
      break;

    case "log":
      if (data.serviceId && data.line != null) {
        handleLogEvent(data.serviceId, data.line, data.instanceId);
      }
      break;

    case "state":
      if (data.serviceId && data.state) {
        if (data.snapshot) {
          handleSnapshotEvent(data.serviceId, data.state, data.timestamp ?? Date.now(), data.command, data.instanceId);
        } else {
          handleStateEvent(data.serviceId, data.state, data.timestamp ?? Date.now(), data.command, data.instanceId);
        }
      }
      break;

    case "ensure_tab":
      if (data.name && data.serviceId) handleEnsureTab(data.name, data.serviceId);
      break;

    case "create_tab":
      if (data.name) handleCreateTab(data.name);
      break;

    case "split_pane":
      if (data.paneId && data.direction) handleSplitPane(data.paneId, data.direction);
      break;

    case "bind_pane":
      if (data.paneId && data.serviceId) handleBindPane(data.paneId, data.serviceId);
      break;
  }
}

export async function startEventListener() {
  await listen<string>("omnidev://event", (event) => {
    let data: OmniDevEvent;
    try {
      data = JSON.parse(event.payload);
    } catch {
      return;
    }
    setConnectionStatus("connected");
    dispatchEvent(data);
  });
}
