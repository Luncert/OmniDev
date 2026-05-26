# Desktop App UI Requirements

## Scope

This document specifies the UI of the OmniDev Desktop App (Tauri + SolidJS). It covers layout, component behavior, visual states, and user interactions. It does not cover the CLI Tool, MCP Server, or Log Channel protocol.

---

## 1. Window Structure

### 1.1 Overall Layout

```
┌─────────────────────────────────────────────────────┐
│  Tab Bar                                [window ctrl]│
├─────────────────────────────────────────────────────┤
│                                                     │
│  Pane Grid (content area)                           │
│                                                     │
└─────────────────────────────────────────────────────┘
```

- The window has no menu bar. All interaction is within the window.
- The Tab Bar is always visible at the top.
- The content area below the Tab Bar is fully occupied by the active Tab's Pane Grid.

### 1.2 Initial State

On Session start, before any Service is registered:

- One default Tab is shown ("Default" or blank label — TBD).
- The Pane Grid shows a single empty placeholder Pane with a brief instruction:
  > "Waiting for Claude Code to start services…"
- No controls are active.

---

## 2. Tab Bar

### 2.1 Tab Item

Each Tab is represented as a pill/chip in the Tab Bar.

| Element | Detail |
|---|---|
| Label | Tab name as provided by `omnidev_create_tab`. Truncated with ellipsis at 20 chars. |
| Active indicator | Underline or filled background distinguishes the active Tab. |
| Click | Switches active Tab. |
| Close | No close button. Tabs persist for the Session lifetime. |

### 2.2 Tab Overflow

If Tabs exceed Tab Bar width, they scroll horizontally within the Tab Bar. No overflow menu.

### 2.3 Tab Creation

New Tabs are appended to the right. Programmatic (via MCP) only — no user-initiated Tab creation.

---

## 3. Pane Grid

### 3.1 Grid Model

Each Tab contains a grid of Panes. Layout is controlled by MCP Tools (`omnidev_split_pane`). The user cannot drag to resize or rearrange Panes.

- Default: single Pane occupying the full content area.
- After `omnidev_split_pane`: splits the target Pane into two equal halves (horizontal or vertical, as specified).
- Panes maintain equal sizing within a split group. No proportional resize.

### 3.2 Pane Binding

Each Pane is bound to one Service via `omnidev_bind_pane`. A Pane cannot be unbound or rebound during a Session.

An unbound Pane (not yet assigned a Service) shows:
> "Unbound — waiting for service…"

### 3.3 Auto-Pane on `omnidev_run`

If no unbound Pane exists when `omnidev_run` is called, the Desktop App automatically creates a new Pane in the active Tab and binds it to the new Service. This ensures every running Service is always visible.

---

## 4. Pane

Each Pane has three zones:

```
┌─────────────────────────────────────────┐
│  Pane Header                            │
├─────────────────────────────────────────┤
│                                         │
│  Log Renderer (scrollable)              │
│                                         │
├─────────────────────────────────────────┤
│  Pane Footer (State Bar)                │
└─────────────────────────────────────────┘
```

### 4.1 Pane Header

| Element | Detail |
|---|---|
| Service ID | Bold label. The `id` passed to `omnidev_run`. |
| Service State badge | Colored pill: `running` (green), `stopped` (grey), `crashed` (red). |
| Crash count | Shown inline when crash count ≥ 1: `✕ 3`. Hidden when 0. |
| Stop button | Icon button. Visible when Service State is `running`. Sends `POST /services/{id}/stop` to Control Channel. |
| Restart button | Icon button. Visible when Service State is `stopped` or `crashed`. Sends `POST /services/{id}/restart`. |

Button states:
- Stop: disabled and shows a spinner while a stop request is in-flight.
- Restart: disabled and shows a spinner while a restart request is in-flight.

### 4.2 Log Renderer

The Log Renderer occupies the main body of the Pane.

- Renders the Log Stream for the bound Service using the vendored `LogBuffer` / `ScrollableBuffer` / `CachedViewRenderer` from Yurlog.
- Font: monospace, 13px default.
- Background: dark (near-black). Text: off-white. No theme switching in MVP.
- New lines auto-scroll to bottom unless the user has scrolled up (scroll-lock-off mode).
- When the user scrolls up, auto-scroll pauses. A "Jump to bottom" button appears at the bottom-right corner of the Log Renderer. Clicking it resumes auto-scroll.
- Max retained lines per Service: 10,000 (configurable post-MVP). Oldest lines are dropped when exceeded.

#### Crash Overlay

When Service State transitions to `crashed`, a semi-transparent red banner overlays the top of the Log Renderer:

```
⚠ Service crashed  [Restart]
```

The `[Restart]` button in the banner is identical in behavior to the Restart button in the Pane Header. The banner remains until the Service is restarted or stopped.

### 4.3 Pane Footer (State Bar)

A slim bar at the bottom of the Pane. Contains:

| Element | Detail |
|---|---|
| Last event | Human-readable text: "Started 14:23:01", "Crashed 14:25:07", "Stopped 14:30:00". |
| Uptime | When `running`: elapsed time since last start, updated every second. E.g., "up 00:02:34". |
| State History toggle | Small link/icon: "History (3 events)". Clicking opens the State History Panel. |

---

## 5. State History Panel

Accessed via the Pane Footer toggle. Appears as a slide-in panel overlaying the right side of the Pane (not a modal window).

| Column | Detail |
|---|---|
| Timestamp | Absolute time `HH:MM:SS`. |
| Event | `started`, `stopped`, `crashed`. |
| Duration | Time the Service was in the previous state. E.g., "ran for 00:01:24". |

Events are listed in reverse chronological order (newest first).

The panel closes on the same toggle click or on Escape.

---

## 6. Connection Status

A persistent status indicator in the top-right corner of the window (outside Tab Bar):

| State | Display |
|---|---|
| Connected | Green dot. No label. |
| Disconnected | Red dot + "CLI Tool offline". |
| Reconnecting | Amber dot + "Reconnecting…" |

"CLI Tool offline" means the Log Channel from the CLI Tool has dropped. The Desktop App continues to show the last known Service States and full Log Streams. All stop/restart buttons are disabled while disconnected.

---

## 7. Empty States & Error States

| Situation | Display |
|---|---|
| No Services registered | Placeholder text in the Pane Grid: "Waiting for Claude Code to start services…" |
| Control Channel request fails (non-2xx) | Toast notification (bottom-right): "Failed to stop/restart {serviceId}". Auto-dismiss 4s. |
| Service ID not found on restart | Toast: "Service '{id}' not found". |

---

## 8. Typography & Color Tokens

This section defines the minimum token set. Exact values to be finalized during implementation.

| Token | Usage | Example value |
|---|---|---|
| `--color-bg` | Window / Pane background | `#0e0e0e` |
| `--color-surface` | Tab Bar, Pane Header/Footer background | `#1a1a1a` |
| `--color-border` | Pane dividers, Tab separators | `#2e2e2e` |
| `--color-text-primary` | Service ID, log text | `#e8e8e8` |
| `--color-text-secondary` | Timestamps, footer labels | `#888888` |
| `--color-state-running` | Running badge | `#22c55e` |
| `--color-state-stopped` | Stopped badge | `#6b7280` |
| `--color-state-crashed` | Crashed badge, crash overlay | `#ef4444` |
| `--color-accent` | Buttons, active Tab indicator | `#6366f1` |
| `--font-mono` | Log Renderer | `"JetBrains Mono", "Fira Code", monospace` |
| `--font-ui` | All UI text | `system-ui, sans-serif` |

---

## 9. Interaction Summary

| Trigger | Action |
|---|---|
| Click Tab | Switch active Tab |
| Click Stop (Pane Header) | `POST /services/{id}/stop` → Control Channel |
| Click Restart (Pane Header or crash banner) | `POST /services/{id}/restart` → Control Channel |
| Scroll up in Log Renderer | Pause auto-scroll |
| Click "Jump to bottom" | Resume auto-scroll |
| Click "History" in Pane Footer | Open State History Panel |
| Click "History" again / Escape | Close State History Panel |

---

## 10. Out of Scope (MVP)

- Theme switching (light mode)
- Drag-to-resize Panes
- User-initiated Tab creation or Tab rename
- Log search / filter
- Pane resize handles
- Log export
- Settings / preferences UI
- Notification badges on Tab for crashes in inactive Tabs (post-MVP consideration)
