# OmniDev

A desktop tool (Tauri) for developers using Claude Code or other AI agents to run multi-service local dev stacks. Solves the visibility problem: knowing what each service is doing and whether it has crashed.

## Language

**Service**:
Any OS process with stdout, registered and started by OmniDev on demand. Not pre-declared in config.
_Avoid_: process, task, job

**CLI Tool**:
A long-running binary that serves three roles: (1) MCP stdio server — Claude Code spawns it once and calls tools like `omnidev_run` via stdin/stdout for the duration of the session; (2) Service owner — starts Services as child processes and captures their stdout/stderr; (3) Log forwarder — streams Log Streams and Service State changes to the Desktop App via HTTP.
_Avoid_: CLI, command, runner

**Desktop App**:
The Tauri GUI application (Rust backend + SolidJS frontend). Hosts an embedded HTTP server that receives Log Streams and Service State updates from the CLI Tool. Renders Panes using the Log Renderer. Does not own Service processes.
_Avoid_: app, GUI, dashboard, frontend

**Session**:
A single run of the Desktop App from open to close. Log history and Service state exist only within a Session — nothing is persisted to disk.
_Avoid_: project, workspace, run

**Service State**:
The current lifecycle status of a Service: running, stopped, or crashed. The Desktop App tracks state transitions and their timestamps.
_Avoid_: status, health

**Log Stream**:
The real-time stdout/stderr output of a running Service, transmitted from the CLI Tool to the Desktop App via SSE or chunked HTTP transfer.
_Avoid_: output, logs, stdout

**State History**:
The record of a Service's lifecycle events within a Session: when it started, crashed, was stopped, and was restarted. Includes crash count.
_Avoid_: history, audit log, timeline

**Log Renderer**:
The virtualized buffer rendering subsystem ported from the Yurlog project. Consists of `LogBuffer` (token stream + viewport window), `ScrollableBuffer` (scroll logic), and `CachedViewRenderer` (incremental diff rendering). Responsible for displaying a Log Stream in the Desktop App without DOM thrashing.
_Avoid_: terminal, log viewer, console

**Control Channel**:
The HTTP server exposed by the CLI Tool (fixed port) that accepts control commands from the Desktop App UI — stop, restart. Separate from the Log Channel. Allows the user to intervene in Service lifecycle directly from the Desktop App without going through Claude Code.
_Avoid_: command channel, reverse channel, callback

**Log Channel**:
The HTTP connection from the CLI Tool to the Desktop App's embedded HTTP server, used to push Log Stream entries and Service State changes. Unidirectional: CLI Tool → Desktop App.
_Avoid_: stream, pipe, push channel

**Log Buffer** (CLI Tool):
The in-memory queue inside the CLI Tool that holds undelivered Log Stream entries when the Desktop App is offline. Flushed to the Desktop App on reconnect. Distinct from the Log Renderer's buffer in the Desktop App.
_Avoid_: cache, queue, backlog

**MCP Server**:
The Model Context Protocol stdio server implemented inside the CLI Tool. Exposes tools (`omnidev_run`, `omnidev_create_tab`, `omnidev_split_pane`, `omnidev_bind_pane`, `omnidev_stop`, `omnidev_restart`) that Claude Code calls to start Services and control layout.
_Avoid_: API, plugin, extension, integration

## Layout

**Tab**:
A named workspace within the Desktop App window. Contains one or more Panes arranged in a grid. Created by Claude Code via MCP Tool.
_Avoid_: workspace, window, view

**Pane**:
A subdivided region within a Tab that displays the Log Stream of exactly one bound Service. Layout is controlled programmatically — no drag-to-resize. Each Pane is permanently bound to one Service for the lifetime of the Session.
_Avoid_: panel, terminal, split, tile

## Example dialogue

> Dev: "The backend crashed again — when did it first go down?"
> OmniDev user: "Check the State History for the backend Service — it shows the crash timestamp and how many times it's been restarted this Session."
> Dev: "Can I see what it was logging right before it crashed?"
> OmniDev user: "Yes, scroll up in the Log Stream — it's all in memory for this Session."
