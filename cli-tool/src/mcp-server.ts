import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ServiceManager } from "./service-manager.js";
import { LogChannel } from "./log-channel.js";
import { ensureDesktopRunning } from "./desktop-launcher.js";

export function createMcpServer(serviceManager: ServiceManager, logChannel: LogChannel): McpServer {
  const server = new McpServer({ name: "omnidev", version: "0.1.0" });

  server.tool(
    "omnidev_run",
    'Start a new process and display its output in the Desktop App. The `id` MUST be a short human-readable name for the process (e.g. "frontend", "api-server", "redis") — it is shown as the pane title in the UI. background=false (default): awaits exit and returns result — use for one-shot commands (install, build, test). background=true: starts the process and returns immediately — use for long-running services (dev server, watcher). With background=true, Claude will be notified via context if the process crashes.',
    {
      id: z.string().describe('Short human-readable process name shown as the pane title (e.g. "frontend", "api-server"). Must be unique per running process.'),
      command: z.string(),
      background: z.boolean().default(false),
    },
    async ({ id, command, background }) => {
      const { launched } = await ensureDesktopRunning();
      const launchNote = launched ? ' Desktop app is starting...' : '';
      try {
        if (!background) {
          const result = await serviceManager.run(id, command);
          const { exitCode, signal, tailLines } = result;
          const succeeded = exitCode === 0 || signal === 'SIGTERM';
          const summary = succeeded
            ? `Process '${id}' finished (exit ${exitCode}).`
            : `Process '${id}' failed (exit ${exitCode ?? signal}).`;
          const output = tailLines.length > 0 ? `\n${tailLines.join('\n')}` : '';
          return { content: [{ type: 'text' as const, text: summary + output + launchNote }], isError: !succeeded };
        }

        // fire-and-forget: spawn and return immediately
        serviceManager.run(id, command);
        return { content: [{ type: 'text' as const, text: `Process '${id}' started in background.${launchNote}` }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_get_output",
    "Get the recent output lines of a running background process. Use this when you need to check on the status or output of a process that was started with background=true.",
    { id: z.string().describe('Process name (the id used in omnidev_run)'), lines: z.number().int().min(1).max(200).default(50) },
    async ({ id, lines }) => {
      await ensureDesktopRunning();
      try {
        const tail = serviceManager.getTailLines(id);
        const slice = tail.slice(-lines);
        const text = slice.length > 0 ? slice.join('\n') : `(no output yet)`;
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_stop",
    "Stop a running process by ID. Use this when the user asks to stop, kill, or terminate a process.",
    { id: z.string().describe('Process name (the id used in omnidev_run)') },
    async ({ id }) => {
      await ensureDesktopRunning();
      try {
        serviceManager.stop(id);
        return { content: [{ type: "text" as const, text: `Process '${id}' stop signal sent.` }] };
      } catch (err) {
        return { content: [{ type: "text" as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_restart",
    "Restart a process by ID. Use this when the user asks to restart or reload a process.",
    { id: z.string().describe('Process name (the id used in omnidev_run)') },
    async ({ id }) => {
      await ensureDesktopRunning();
      try {
        serviceManager.restart(id);
        return { content: [{ type: "text" as const, text: `Process '${id}' restarting.` }] };
      } catch (err) {
        return { content: [{ type: "text" as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_list",
    "List all processes currently tracked by this OmniDev MCP server, with their state and command. Call this before starting a process to avoid duplicates, or to find the id of a running process.",
    {},
    async () => {
      await ensureDesktopRunning();
      const services = serviceManager.listServices();
      if (services.length === 0) {
        return { content: [{ type: "text" as const, text: "No processes tracked." }] };
      }
      const now = Date.now();
      const lines = services.map(({ id, state, command, startedAt }) => {
        const uptimeSec = Math.floor((now - startedAt) / 1000);
        const h = Math.floor(uptimeSec / 3600).toString().padStart(2, "0");
        const m = Math.floor((uptimeSec % 3600) / 60).toString().padStart(2, "0");
        const s = (uptimeSec % 60).toString().padStart(2, "0");
        return `${id}  [${state}]  uptime=${h}:${m}:${s}  cmd=${command}`;
      });
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    },
  );

  server.tool(
    "omnidev_create_tab",
    "Create a new named Tab in the Desktop App. Use this when the user asks to open a new tab or create a new workspace tab.",
    { name: z.string() },
    async ({ name }) => {
      await ensureDesktopRunning();
      logChannel.push({ type: "create_tab", name });
      return { content: [{ type: "text" as const, text: `Tab '${name}' creation requested.` }] };
    },
  );

  server.tool(
    "omnidev_split_pane",
    "Split an existing Pane into two halves. Use this when the user asks to split a pane or panel horizontally or vertically.",
    { paneId: z.string(), direction: z.enum(["horizontal", "vertical"]) },
    async ({ paneId, direction }) => {
      await ensureDesktopRunning();
      logChannel.push({ type: "split_pane", paneId, direction });
      return { content: [{ type: "text" as const, text: `Pane '${paneId}' split ${direction}.` }] };
    },
  );

  server.tool(
    "omnidev_bind_pane",
    "Bind a Pane to a process so it displays that process's Log Stream. Use this when the user asks to show logs of a process in a pane, or connect a pane to a process.",
    { paneId: z.string(), processId: z.string() },
    async ({ paneId, processId }) => {
      await ensureDesktopRunning();
      logChannel.push({ type: "bind_pane", paneId, processId });
      return { content: [{ type: "text" as const, text: `Pane '${paneId}' bound to process '${processId}'.` }] };
    },
  );

  return server;
}

export async function runMcpServer(server: McpServer): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
