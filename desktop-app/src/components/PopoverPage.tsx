import { Component, For, Show, createSignal, onMount, onCleanup } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { startEventListener, dispatchEvent } from "../events";
import { state, setActiveTab, resetState } from "../store";
import "../popover.css";

const PopoverPage: Component = () => {
  const [tick, setTick] = createSignal(0);
  let rootRef: HTMLDivElement | undefined;

  let bodyRef: HTMLDivElement | undefined;

  async function applySnapshot() {
    const snapshot = await invoke<unknown[]>("request_snapshot");
    resetState();
    for (const item of snapshot) {
      try { dispatchEvent(item as Parameters<typeof dispatchEvent>[0]); } catch (e) { console.error(e); }
    }
  }

  function syncHeight() {
    if (!rootRef || !bodyRef) return;
    const headerH = rootRef.querySelector(".popover-header")?.clientHeight ?? 0;
    invoke("resize_popover", { height: headerH + bodyRef.scrollHeight }).catch(() => {});
  }

  async function syncHeightAndShow() {
    if (!rootRef || !bodyRef) return;
    // Wait for SolidJS reactive DOM update to paint before measuring.
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const headerH = rootRef.querySelector(".popover-header")?.clientHeight ?? 0;
    await invoke("resize_popover", { height: headerH + bodyRef.scrollHeight });
    await invoke("show_popover");
  }

  onMount(async () => {
    await startEventListener();
    listen<string>("omnidev://activate-tab", (e) => setActiveTab(e.payload));
    listen("omnidev://popover-will-show", async () => {
      await applySnapshot();
      await syncHeightAndShow();
    });
    await applySnapshot();
    await syncHeightAndShow();
    const id = setInterval(() => setTick((t) => t + 1), 1000);

    const ro = new ResizeObserver(syncHeight);
    if (rootRef) ro.observe(rootRef);
    if (bodyRef) ro.observe(bodyRef);

    onCleanup(() => {
      clearInterval(id);
      ro.disconnect();
    });
  });

  const uptime = (startedAt: number) => {
    tick();
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const h = Math.floor(elapsed / 3600).toString().padStart(2, "0");
    const m = Math.floor((elapsed % 3600) / 60).toString().padStart(2, "0");
    const s = (elapsed % 60).toString().padStart(2, "0");
    return `${h}:${m}:${s}`;
  };

  const services = () => Object.values(state.services);

  function openTab(tabId: string) {
    invoke("activate_tab", { tabId });
  }

  return (
    <div ref={rootRef} class="popover-root">
      <div class="popover-header">
        <span class="popover-title">OmniDev</span>
        <button class="popover-open-btn" onClick={() => invoke("open_main_window")}>
          Open ↗
        </button>
      </div>

      <div ref={bodyRef} class="popover-body">
      <Show when={services().length === 0}>
        <div class="popover-empty">No services running</div>
      </Show>

      <For each={state.tabs}>
        {(tab) => {
          const boundPanes = () => tab.panes.filter((p) => p.serviceId !== null);
          return (
            <Show when={boundPanes().length > 0}>
              <div class="popover-section">
                <button class="popover-tab-name" onClick={() => openTab(tab.id)}>
                  {tab.name}
                </button>
                <For each={boundPanes()}>
                  {(pane) => {
                    const svc = () => state.services[pane.serviceId!];
                    return (
                      <Show when={svc()}>
                        <div class="popover-service-row">
                          <span class="popover-service-id">{pane.serviceId}</span>
                          <span class={`state-badge state-badge--${svc()!.state}`}>
                            {svc()!.state}
                          </span>
                          <Show when={svc()!.state === "running"}>
                            <span class="popover-uptime">{uptime(svc()!.startedAt)}</span>
                          </Show>
                          <Show when={svc()!.crashCount > 0}>
                            <span class="crash-count">✕{svc()!.crashCount}</span>
                          </Show>
                        </div>
                      </Show>
                    );
                  }}
                </For>
              </div>
            </Show>
          );
        }}
      </For>
      </div>
    </div>
  );
};

export default PopoverPage;
