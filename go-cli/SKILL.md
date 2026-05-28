---
name: omnidev
description: Manage OmniDev services and tabs via the omnidev CLI Tool — start/stop/restart services, stream logs. Tab management is automatic via "Tab/Service Name" syntax.
trigger: /omnidev
---

# /omnidev

You have access to the `omnidev` CLI at `~/bin/omnidev` (also on PATH).

The Desktop App must be running on port 7001. If commands fail with a connection error, tell the user the Desktop App is not running.

## Commands

```bash
# Services
omnidev list                                        # list all services with state
omnidev run <name> <command>                          # start a service (no tab grouping)
omnidev run <Tab>/<name> <command>                    # start a service inside a named Tab
omnidev run <Tab>/<name> <command> -b                 # start without streaming (returns immediately)
omnidev stop <name>                                   # stop a running service
omnidev restart <name>                                # restart with same command
omnidev restart <name> -c "new cmd"                   # restart with a different command
omnidev output <name>                                 # last 50 lines of Log Stream
omnidev output <name> -n 100                          # last N lines
```

## Tab management

Tabs are created automatically — **never run a separate tab-creation step**.

Use `Tab/Service Name` as the first argument to `run`:

```bash
omnidev run "Pricing Agent/monitor" "npm run monitor" -b
omnidev run "Pricing Agent/worker" "npm run worker" -b
```

Both services appear under the "Pricing Agent" Tab. If the Tab does not exist it is created. If it already exists the service is added to it.

## Domain language (from CONTEXT.md)

| Term | Meaning |
|------|---------|
| **Service** | A managed OS process — use this word, not "process" or "job" |
| **Tab** | A named workspace containing Panes — created automatically |
| **Pane** | A region in a Tab that displays one Service's Log Stream |
| **Log Stream** | The stdout/stderr of a Service — use this, not "output" or "logs" |
| **Service State** | `running` · `stopped` · `crashed` |
| **Session** | One run of the Desktop App — state is in-memory only |

## Common workflows

**Start a dev stack grouped by concern:**
```bash
omnidev run "Backend/api"      "cd ~/myapp && npm run server"  -b
omnidev run "Backend/worker"   "cd ~/myapp && npm run worker"  -b
omnidev run "Frontend/dev"     "cd ~/myapp && npm run dev"     -b
```

**Check what's running:**
```bash
omnidev list
```

**Tail a service's Log Stream:**
```bash
omnidev output api -n 100
```

**Restart a crashed service:**
```bash
omnidev restart api
```

## Rules

1. **Use domain language** — say "Service", "Pane", "Log Stream", "Tab". Never say "process", "terminal", "logs", "panel".
2. **Always use `Tab/Service Name`** when starting services — never manage tabs separately.
3. **`--background` for multi-service setups** — streaming blocks; use it only when the user wants to watch a single service.
4. **Nothing persists** — the Desktop App holds all state in memory. On restart, start fresh.
