import { describe, it, expect } from "vitest";
import {
  handleLogEvent, handleStateEvent, handleCreateTab, handleSplitPane,
  handleBindPane, removePane, setActiveTab, setConnectionStatus, setTabPage,
  state, RUN_SEPARATOR,
} from "./store";

// Each test uses a unique serviceId to avoid cross-test state pollution
// (store is a module-level singleton)

let seq = 0;
const svc = () => `test-svc-${seq++}`;

describe("handleLogEvent", () => {
  it("appends a log line to a new service", () => {
    const id = svc();
    handleLogEvent(id, "hello");
    expect(state.services[id].lines).toEqual(["hello"]);
  });

  it("appends multiple lines in order", () => {
    const id = svc();
    handleLogEvent(id, "line1");
    handleLogEvent(id, "line2");
    handleLogEvent(id, "line3");
    expect(state.services[id].lines).toEqual(["line1", "line2", "line3"]);
  });

  it("auto-creates service with state=running when first log arrives", () => {
    const id = svc();
    handleLogEvent(id, "boot");
    expect(state.services[id].state).toBe("running");
  });

  it("truncates buffer to 10000 lines by removing oldest (shift)", () => {
    const id = svc();
    for (let i = 0; i < 10001; i++) handleLogEvent(id, `line-${i}`);
    const lines = state.services[id].lines;
    expect(lines.length).toBe(10000);
    // oldest line (line-0) was shifted out
    expect(lines[0]).toBe("line-1");
    // newest line is still present
    expect(lines[lines.length - 1]).toBe("line-10000");
  });

  it("does not truncate when exactly at 10000 lines", () => {
    const id = svc();
    for (let i = 0; i < 10000; i++) handleLogEvent(id, `l${i}`);
    expect(state.services[id].lines.length).toBe(10000);
  });
});

describe("handleStateEvent — separator insertion", () => {
  it("does NOT insert separator on first start (empty buffer)", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now());
    expect(state.services[id].lines).toEqual([]);
  });

  it("inserts RUN_SEPARATOR when service restarts after having logs", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now());
    handleLogEvent(id, "before restart");
    handleStateEvent(id, "stopped", Date.now());
    handleStateEvent(id, "running", Date.now());
    const lines = state.services[id].lines;
    expect(lines).toContain(RUN_SEPARATOR);
    const sepIdx = lines.indexOf(RUN_SEPARATOR);
    expect(lines[sepIdx - 1]).toBe("before restart");
  });

  it("does NOT insert separator when restarting with empty buffer", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now());
    handleStateEvent(id, "stopped", Date.now());
    handleStateEvent(id, "running", Date.now());
    // buffer was empty, no separator
    expect(state.services[id].lines).toEqual([]);
  });

  it("increments crashCount on crashed event", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now());
    handleStateEvent(id, "crashed", Date.now());
    expect(state.services[id].crashCount).toBe(1);
    handleStateEvent(id, "running", Date.now());
    handleStateEvent(id, "crashed", Date.now());
    expect(state.services[id].crashCount).toBe(2);
  });

  it("does not increment crashCount on normal stop", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now());
    handleStateEvent(id, "stopped", Date.now());
    expect(state.services[id].crashCount).toBe(0);
  });

  it("records history entries in reverse-chronological order", () => {
    const id = svc();
    const t0 = 1000;
    const t1 = 2000;
    handleStateEvent(id, "running", t0);
    handleStateEvent(id, "stopped", t1);
    const history = state.services[id].history;
    expect(history[0].event).toBe("stopped");
    expect(history[1].event).toBe("started");
  });

  it("computes duration between consecutive history entries", () => {
    const id = svc();
    handleStateEvent(id, "running", 1000);
    handleStateEvent(id, "stopped", 4000);
    expect(state.services[id].history[0].duration).toBe(3000);
  });

  it("stores command on started event", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now(), "node server.js");
    expect(state.services[id].history[0].command).toBe("node server.js");
  });

  it("does not store command on stopped event", () => {
    const id = svc();
    handleStateEvent(id, "running", Date.now(), "node server.js");
    handleStateEvent(id, "stopped", Date.now());
    expect(state.services[id].history[0].command).toBeUndefined();
  });
});

describe("RUN_SEPARATOR constant", () => {
  it("is a non-empty string not equal to any normal log content", () => {
    expect(typeof RUN_SEPARATOR).toBe("string");
    expect(RUN_SEPARATOR.length).toBeGreaterThan(0);
    expect(RUN_SEPARATOR).not.toBe("hello");
  });
});

describe("handleCreateTab", () => {
  it("creates a new tab and makes it active", () => {
    const before = state.tabs.length;
    handleCreateTab("My Tab");
    expect(state.tabs.length).toBe(before + 1);
    const newTab = state.tabs[state.tabs.length - 1];
    expect(newTab.name).toBe("My Tab");
    expect(state.activeTabId).toBe(newTab.id);
  });

  it("new tab starts with one unbound pane", () => {
    handleCreateTab("Tab2");
    const newTab = state.tabs[state.tabs.length - 1];
    expect(newTab.panes.length).toBe(1);
    expect(newTab.panes[0].serviceId).toBeNull();
  });
});

describe("handleSplitPane", () => {
  it("inserts a new pane after the target pane", () => {
    handleCreateTab("SplitTab");
    const tabId = state.activeTabId;
    const tab = () => state.tabs.find(t => t.id === tabId)!;
    const originalPaneId = tab().panes[0].id;
    handleSplitPane(originalPaneId, "horizontal");
    expect(tab().panes.length).toBe(2);
    expect(tab().panes[0].id).toBe(originalPaneId);
  });

  it("does nothing if paneId is not found", () => {
    const before = state.tabs.reduce((acc, t) => acc + t.panes.length, 0);
    handleSplitPane("nonexistent-pane", "vertical");
    const after = state.tabs.reduce((acc, t) => acc + t.panes.length, 0);
    expect(after).toBe(before);
  });
});

describe("handleBindPane", () => {
  it("binds a pane to a service", () => {
    handleCreateTab("BindTab");
    const tabId = state.activeTabId;
    const paneId = state.tabs.find(t => t.id === tabId)!.panes[0].id;
    handleBindPane(paneId, "my-service");
    const pane = state.tabs.find(t => t.id === tabId)!.panes.find(p => p.id === paneId);
    expect(pane!.serviceId).toBe("my-service");
  });
});

describe("removePane", () => {
  it("removes a pane when more than one pane exists", () => {
    handleCreateTab("RemoveTab");
    const tabId = state.activeTabId;
    const tab = () => state.tabs.find(t => t.id === tabId)!;
    const baseCount = tab().panes.length;
    const paneId = tab().panes[0].id;
    handleSplitPane(paneId, "horizontal");
    expect(tab().panes.length).toBe(baseCount + 1);
    removePane(paneId);
    expect(tab().panes.length).toBe(baseCount);
  });

  it("does not remove the last pane in a tab", () => {
    handleCreateTab("SinglePaneTab");
    const tabId = state.activeTabId;
    const tab = () => state.tabs.find(t => t.id === tabId)!;
    // remove all panes until only 1 remains, then try to remove it
    while (tab().panes.length > 1) removePane(tab().panes[0].id);
    const before = tab().panes.length;
    removePane(tab().panes[0].id);
    expect(tab().panes.length).toBe(before);
  });
});

describe("setActiveTab", () => {
  it("changes the active tab id", () => {
    handleCreateTab("TabA");
    handleCreateTab("TabB");
    const tabA = state.tabs[state.tabs.length - 2];
    setActiveTab(tabA.id);
    expect(state.activeTabId).toBe(tabA.id);
  });
});

describe("setConnectionStatus", () => {
  it("updates connection status", () => {
    setConnectionStatus("connected");
    expect(state.connectionStatus).toBe("connected");
    setConnectionStatus("disconnected");
    expect(state.connectionStatus).toBe("disconnected");
  });
});

describe("setTabPage", () => {
  it("sets the page on the specified tab", () => {
    handleCreateTab("PagedTab");
    const tabId = state.tabs.find(t => t.name === "PagedTab")!.id;
    setTabPage(tabId, 2);
    expect(state.tabs.find(t => t.id === tabId)!.page).toBe(2);
  });

  it("new tabs start on page 0", () => {
    handleCreateTab("FreshTab");
    const tab = state.tabs.find(t => t.name === "FreshTab")!;
    expect(tab.page).toBe(0);
  });

  it("does nothing for unknown tabId", () => {
    expect(() => setTabPage("nonexistent-tab", 5)).not.toThrow();
  });
});
