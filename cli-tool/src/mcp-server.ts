import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ServiceManager } from "./service-manager.js";
import { LogChannel } from "./log-channel.js";

export function createMcpServer(serviceManager: ServiceManager, logChannel: LogChannel): McpServer {
  const server = new McpServer({ name: "omnidev", version: "0.1.0" });

  server.tool(
    "omnidev_run",
    'Start a new process and display its output in the Desktop App. background=false (default): awaits exit, returns result — use for one-shot commands (install, build, test). background=true: waits for startup confirmation then detaches — use for long-running services (dev server, watcher). With background=true, pass readyPattern (JS regex) to resolve as soon as a matching output line appears (e.g. "listening|ready|started"); otherwise waits startupTimeout ms (default 10s). Returns startup output and status: ready/timeout/crashed.',
    {
      id: z.string(),
      command: z.string(),
      background: z.boolean().default(false),
      readyPattern: z.string().optional(),
      startupTimeout: z.number().int().min(1000).max(60_000).default(10_000),
    },
    async ({ id, command, background, readyPattern, startupTimeout }) => {
      try {
        if (!background) {
          const result = await serviceManager.run(id, command);
          const { exitCode, signal, tailLines } = result;
          const succeeded = exitCode === 0 || signal === 'SIGTERM';
          const summary = succeeded
            ? `Process '${id}' finished (exit ${exitCode}).`
            : `Process '${id}' failed (exit ${exitCode ?? signal}).`;
          const output = tailLines.length > 0 ? `\n${tailLines.join('\n')}` : '';
          return { content: [{ type: 'text' as const, text: summary + output }], isError: !succeeded };
        }

        let pattern: RegExp | undefined;
        if (readyPattern) {
          try { pattern = new RegExp(readyPattern); }
          catch { return { content: [{ type: 'text' as const, text: `Invalid readyPattern: ${readyPattern}` }], isError: true }; }
        }

        const result = await serviceManager.runAndWaitForReady(id, command, { readyPattern: pattern, timeoutMs: startupTimeout });
        const output = result.lines.length > 0 ? `\n${result.lines.join('\n')}` : '';

        if (result.status === 'crashed') {
          return { content: [{ type: 'text' as const, text: `Process '${id}' crashed during startup.${output}` }], isError: true };
        }
        const label = result.status === 'ready'
          ? `Process '${id}' is ready (pattern matched).`
          : `Process '${id}' started (still running after ${startupTimeout}ms).`;
        return { content: [{ type: 'text' as const, text: label + output }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_get_output",
    "Get the recent output lines of a running background process. Use this when you need to check on the status or output of a process that was started with background=true.",
    { id: z.string(), lines: z.number().int().min(1).max(200).default(50) },
    async ({ id, lines }) => {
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
    "Stop a running process by ID. Use this when the user asks to stop, kill, or terminate a process.",
    { id: z.string() },
    async ({ id }) => {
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
    { id: z.string() },
    async ({ id }) => {
      try {
        serviceManager.restart(id);
        return { content: [{ type: "text" as const, text: `Process '${id}' restarting.` }] };
      } catch (err) {
        return { content: [{ type: "text" as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_create_tab",
    "Create a new named Tab in the Desktop App. Use this when the user asks to open a new tab or create a new workspace tab.",
    { name: z.string() },
    async ({ name }) => {
      logChannel.push({ type: "create_tab", name });
      return { content: [{ type: "text" as const, text: `Tab '${name}' creation requested.` }] };
    },
  );

  server.tool(
    "omnidev_split_pane",
    "Split an existing Pane into two halves. Use this when the user asks to split a pane or panel horizontally or vertically.",
    { paneId: z.string(), direction: z.enum(["horizontal", "vertical"]) },
    async ({ paneId, direction }) => {
      logChannel.push({ type: "split_pane", paneId, direction });
      return { content: [{ type: "text" as const, text: `Pane '${paneId}' split ${direction}.` }] };
    },
  );

  server.tool(
    "omnidev_bind_pane",
    "Bind a Pane to a process so it displays that process's Log Stream. Use this when the user asks to show logs of a process in a pane, or connect a pane to a process.",
    { paneId: z.string(), processId: z.string() },
    async ({ paneId, processId }) => {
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
