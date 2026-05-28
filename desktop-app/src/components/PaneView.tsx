import { Component, Show, createSignal, onMount, onCleanup } from "solid-js";
import { state } from "../store";
import LogRenderer, { LogRendererApi } from "./LogRenderer";
import StateHistoryPanel from "./StateHistoryPanel";

interface Props {
  paneId: string;
  serviceId: string | null;
  isOnlyPane: boolean;
  onRemove: () => void;
  initialScrollTop?: number;
  initialAutoScroll?: boolean;
  onScrollChange?: (scrollTop: number, autoScroll: boolean) => void;
}

const CONTROL_PORT = 7001;

const PaneView: Component<Props> = (props) => {
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [stopInFlight, setStopInFlight] = createSignal(false);
  const [restartInFlight, setRestartInFlight] = createSignal(false);
  const [toastMsg, setToastMsg] = createSignal<string | null>(null);
  const [tick, setTick] = createSignal(0);
  const [notAtBottom, setNotAtBottom] = createSignal(!(props.initialAutoScroll ?? true));
  let logApi: LogRendererApi | undefined;
  let historyPanelRef: HTMLDivElement | undefined;

  onMount(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);

    const onMouseDown = (e: MouseEvent) => {
      if (historyOpen() && historyPanelRef && !historyPanelRef.contains(e.target as Node)) {
        setHistoryOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);

    onCleanup(() => {
      clearInterval(id);
      document.removeEventListener("mousedown", onMouseDown);
    });
  });

  const service = () => (props.serviceId ? (state.services[props.serviceId] ?? null) : null);

  const connected = () => state.connectionStatus === "connected";

  async function controlRequest(action: "stop" | "restart") {
    const id = props.serviceId;
    if (!id) return;
    const setter = action === "stop" ? setStopInFlight : setRestartInFlight;
    setter(true);
    try {
      const body = action === "restart" ? JSON.stringify({ command: service()?.command }) : undefined;
      const res = await fetch(`http://127.0.0.1:${CONTROL_PORT}/services/${id}/${action}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        showToast(`Failed to ${action} ${id}: ${body.error ?? res.statusText}`);
      }
    } catch {
      showToast(`Failed to ${action} ${id}: network error`);
    } finally {
      setter(false);
    }
  }

  async function handleRemove() {
    const svc = service();
    if (svc?.state === "running") {
      const confirmed = window.confirm(`Stop "${props.serviceId}" and remove pane?`);
      if (!confirmed) return;
      const id = props.serviceId!;
      try {
        await fetch(`http://127.0.0.1:${CONTROL_PORT}/services/${id}/stop`, { method: "POST" });
      } catch {
        // best-effort stop; remove pane regardless
      }
    }
    props.onRemove();
  }

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  }

  const uptime = () => {
    tick();
    const svc = service();
    if (!svc || svc.state !== "running") return null;
    const elapsed = Math.floor((Date.now() - svc.startedAt) / 1000);
    const h = Math.floor(elapsed / 3600)
      .toString()
      .padStart(2, "0");
    const m = Math.floor((elapsed % 3600) / 60)
      .toString()
      .padStart(2, "0");
    const s = (elapsed % 60).toString().padStart(2, "0");
    return `up ${h}:${m}:${s}`;
  };

  const lastEventText = () => {
    const svc = service();
    if (!svc || svc.history.length === 0) return null;
    const e = svc.history[0];
    const t = new Date(e.timestamp);
    const ts = `${t.getHours().toString().padStart(2, "0")}:${t.getMinutes().toString().padStart(2, "0")}:${t.getSeconds().toString().padStart(2, "0")}`;
    const label = e.event === "started" ? "Started" : e.event === "stopped" ? "Stopped" : "Crashed";
    return `${label} ${ts}`;
  };

  return (
    <div class="pane">
      {/* Header */}
      <div class="pane-header">
        <Show
          when={service()}
          fallback={
            <div style={{ display: "flex", "align-items": "center", gap: "8px", width: "100%" }}>
              <span class="pane-unbound">Unbound — waiting for action…</span>
              <Show when={!props.isOnlyPane}>
                <button
                  class="pane-btn pane-btn--close"
                  onClick={props.onRemove}
                  title="Remove pane"
                  style={{ "margin-left": "auto" }}
                >
                  ✕
                </button>
              </Show>
            </div>
          }
        >
          <span class="pane-service-id">{props.serviceId}</span>
          <span class={`state-badge state-badge--${service()!.state}`}>{service()!.state}</span>
          <Show when={service()!.crashCount > 0}>
            <span class="crash-count">✕ {service()!.crashCount}</span>
          </Show>
          <div class="pane-actions">
            <Show when={service()!.state === "running"}>
              <button class="pane-btn" disabled={stopInFlight() || !connected()} onClick={() => controlRequest("stop")}>
                {stopInFlight() ? "…" : "■"}
              </button>
            </Show>
            <Show when={service()!.state !== "running"}>
              <button
                class="pane-btn"
                disabled={restartInFlight() || !connected()}
                onClick={() => controlRequest("restart")}
              >
                {restartInFlight() ? "…" : "↺"}
              </button>
            </Show>
            <button class="pane-btn pane-btn--close" onClick={handleRemove} title="Remove pane">
              ✕
            </button>
          </div>
        </Show>
      </div>

      {/* Log Renderer */}
      <div class="pane-body">
        <Show when={service()}>
          <Show when={service()!.state === "crashed"}>
            <div class="crash-banner">
              ⚠ Service crashed
              <button
                class="pane-btn pane-btn--inline"
                disabled={restartInFlight() || !connected()}
                onClick={() => controlRequest("restart")}
              >
                {restartInFlight() ? "…" : "Restart"}
              </button>
            </div>
          </Show>
          <LogRenderer
            lines={service()!.lines}
            ref={(api) => { logApi = api; }}
            initialScrollTop={props.initialScrollTop}
            initialAutoScroll={props.initialAutoScroll}
            onScrollChange={props.onScrollChange}
            onNotAtBottom={() => setNotAtBottom(true)}
            onAtBottom={() => setNotAtBottom(false)}
          />
        </Show>
        <Show when={!service()}>
          <div class="empty-state">Waiting for AI to start process…</div>
        </Show>
      </div>

      {/* Footer */}
      <div class="pane-footer">
        <span class="footer-event">{lastEventText()}</span>
        <Show when={uptime()}>
          <span class="footer-uptime">{uptime()}</span>
        </Show>
        <Show when={notAtBottom()}>
          <button class="footer-scroll-btn" onClick={() => { setNotAtBottom(false); logApi?.scrollToBottom(); }}>
            ↓ Bottom
          </button>
        </Show>
        <Show when={service()}>
          <button class="footer-history-btn" onClick={() => setHistoryOpen(!historyOpen())}>
            History ({service()!.history.length} events)
          </button>
        </Show>
      </div>

      {/* State History Panel */}
      <Show when={historyOpen() && service()}>
        <StateHistoryPanel ref={(el: HTMLDivElement) => { historyPanelRef = el; }} history={service()!.history} onClose={() => setHistoryOpen(false)} />
      </Show>

      {/* Toast */}
      <Show when={toastMsg()}>
        <div class="toast">{toastMsg()}</div>
      </Show>
    </div>
  );
};

export default PaneView;
