# OmniDev

A desktop tool (Tauri) for developers using Claude Code or other AI agents to run multi-service local dev stacks. Solves the visibility problem: knowing what each service is doing and whether it has crashed.

## Language

**Service**:
Any OS process with stdout, registered and started by OmniDev on demand. Not pre-declared in config.
_Avoid_: process, task, job

**CLI Tool**:
A stateless Go CLI (`omnidev`) that Claude Code invokes directly via shell. Each invocation makes a single HTTP request to the Desktop App's API (port 7001) and exits. Commands: `run`, `stop`, `restart`, `list`, `output`, `create-tab`, `split-pane`, `bind-pane`. The `run` command streams output via SSE until the process exits.
_Avoid_: CLI, command, runner

**Desktop App**:
The Tauri GUI application (Rust backend + SolidJS frontend). Owns Service processes. Exposes an HTTP API on port 7001 that the CLI Tool calls. Renders Panes using the Log Renderer. Emits Tauri events (`omnidev://event`) to the frontend for live updates.
_Avoid_: app, GUI, dashboard, frontend

**Session**:
A single run of the Desktop App from open to close. Log history and Service state exist only within a Session — nothing is persisted to disk.
_Avoid_: project, workspace, run

**Service State**:
The current lifecycle status of a Service: running, stopped, or crashed. The Desktop App tracks state transitions and their timestamps.
_Avoid_: status, health

**Log Stream**:
The real-time stdout/stderr output of a running Service, stored in the Desktop App and streamed to the CLI Tool via SSE on demand.
_Avoid_: output, logs, stdout

**State History**:
The record of a Service's lifecycle events within a Session: when it started, crashed, was stopped, and was restarted. Includes crash count.
_Avoid_: history, audit log, timeline

**Log Renderer**:
The virtualized buffer rendering subsystem ported from the Yurlog project. Consists of `LogBuffer` (token stream + viewport window), `ScrollableBuffer` (scroll logic), and `CachedViewRenderer` (incremental diff rendering). Responsible for displaying a Log Stream in the Desktop App without DOM thrashing.
_Avoid_: terminal, log viewer, console

## Layout

**Tab**:
A named workspace within the Desktop App window. Contains one or more Panes arranged in a grid. Created by Claude Code via CLI Tool.
_Avoid_: workspace, window, view

**Pane**:
A subdivided region within a Tab that displays the Log Stream of exactly one bound Service. Layout is controlled programmatically — no drag-to-resize. Each Pane is permanently bound to one Service for the lifetime of the Session.
_Avoid_: panel, terminal, split, tile

## Example dialogue

> Dev: "The backend crashed again — when did it first go down?"
> OmniDev user: "Check the State History for the backend Service — it shows the crash timestamp and how many times it's been restarted this Session."
> Dev: "Can I see what it was logging right before it crashed?"
> OmniDev user: "Yes, scroll up in the Log Stream — it's all in memory for this Session."
