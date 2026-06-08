# OmniDev

A desktop tool for developers using Claude Code or other AI agents to run multi-service local dev stacks. Solves the visibility problem: knowing what each service is doing and whether it has crashed.

## Problem

> "Claude Code can run my project, but I can't tell what each service is doing or which one went down."

When an AI agent drives your dev stack, you lose visibility. OmniDev gives it back.

## Architecture

OmniDev has three components:

| Component | Description |
|---|---|
| **CLI Tool** (`go-cli/`) | Stateless Go CLI (`omnidev`) that Claude Code invokes via shell. Each call makes a single HTTP request to the Desktop App or TUI App and exits. |
| **Desktop App** (`desktop-app/`) | Tauri app (Rust + SolidJS). Owns Service processes, exposes an HTTP API on port 7001, and renders Log Streams in a Tab/Pane layout. |
| **TUI App** (`tui-app/`) | Terminal alternative to the Desktop App built with opentui + TypeScript. Runs in headless/SSH environments. Exposes the same API on port 7001. |

The Desktop App and TUI App are mutually exclusive — only one runs at a time. The CLI Tool works with either transparently.

## Concepts

- **Service** — any OS process started by OmniDev on demand (e.g. `npm run dev`, `go run .`)
- **Log Stream** — real-time stdout/stderr of a running Service, kept in memory for the Session
- **Service State** — `running`, `stopped`, or `crashed`
- **State History** — lifecycle events for a Service within a Session: start times, crash count, durations
- **Tab** — a named workspace in the window containing one or more Panes
- **Pane** — a region in a Tab displaying the Log Stream of one bound Service
- **Session** — a single run of the Desktop App or TUI App; nothing is persisted to disk

## CLI Tool Commands

```sh
omnidev run <id> <command>      # Start a service and stream its output
omnidev stop <id>               # Stop a running service
omnidev restart <id>            # Restart a service
omnidev list                    # List all services and their states
omnidev output <id>             # Tail the log stream of a service
omnidev create-tab <name>       # Create a named Tab in the UI
omnidev split-pane <pane>       # Split a Pane horizontally or vertically
omnidev bind-pane <pane> <id>   # Bind a Pane to a Service
omnidev tui                     # Launch the TUI App
```

## API

Both the Desktop App and TUI App expose an HTTP API on **port 7001**:

```
POST /services/:id/stop
POST /services/:id/restart
GET  /services
```

Log Streams are delivered via **SSE on port 7002** with a unified event format:

```json
{ "type": "log",   "serviceId": "backend", "line": "Server started on :3000" }
{ "type": "state", "serviceId": "backend", "state": "running|stopped|crashed", "timestamp": 1234567890 }
```

## Desktop App UI

- **Tab Bar** at the top — switch between named workspaces
- **Pane Grid** — each Pane shows the Log Stream of one Service
- **Pane Header** — Service ID, state badge, crash count, stop/restart buttons
- **Pane Footer** — last event timestamp, uptime counter, State History toggle
- **Crash overlay** — red banner when a Service crashes, with a Restart shortcut
- **Connection status** — green/amber/red dot indicating CLI Tool connectivity

## Development

### Prerequisites

- Go 1.25+ (CLI Tool)
- Rust + Cargo (Desktop App backend)
- Node.js / Bun (Desktop App frontend, TUI App)

### CLI Tool

```sh
cd go-cli
go build -o omnidev .
```

### Desktop App

```sh
cd desktop-app
npm install
npm run tauri dev
```

### TUI App

```sh
cd tui-app
bun install
bun run dev
```

## Design Docs

| Doc | Contents |
|---|---|
| `CONTEXT.md` | Canonical terminology and architecture |
| `Docs/MVP.md` | Core requirements and target users |
| `Docs/IMPLEMENTATION_PLAN.md` | Phase-by-phase build plan |
| `Docs/UI_REQUIREMENTS.md` | Desktop App layout and component spec |
| `Docs/TUI_IMPLEMENTATION_PLAN.md` | TUI App design decisions and keyboard layout |
| `Docs/TESTING.md` | Testing strategy |
