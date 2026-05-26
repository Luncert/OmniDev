import { listen } from "@tauri-apps/api/event";
import {
  handleStateEvent,
  handleLogEvent,
  handleCreateTab,
  handleSplitPane,
  handleBindPane,
  setConnectionStatus,
} from "./store";

interface OmniDevEvent {
  type: string;
  serviceId?: string;
  line?: string;
  state?: "running" | "stopped" | "crashed";
  timestamp?: number;
  name?: string;
  paneId?: string;
  direction?: "horizontal" | "vertical";
}

export async function startEventListener() {
  await listen<string>("omnidev://event", (event) => {
    let data: OmniDevEvent;
    try {
      data = JSON.parse(event.payload);
    } catch {
      return;
    }

    switch (data.type) {
      case "log":
        if (data.serviceId && data.line != null) {
          handleLogEvent(data.serviceId, data.line);
          setConnectionStatus("connected");
        }
        break;

      case "state":
        if (data.serviceId && data.state) {
          handleStateEvent(data.serviceId, data.state, data.timestamp ?? Date.now());
          setConnectionStatus("connected");
        }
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
  });
}
