import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ServiceManager } from "./service-manager.js";
import { LogChannel } from "./log-channel.js";

export function createMcpServer(serviceManager: ServiceManager, logChannel: LogChannel): McpServer {
  const server = new McpServer({ name: "omnidev", version: "0.1.0" });

  server.tool(
    "omnidev_run",
    'Start a new process and display its output in the Desktop App. Use this when the user asks to run, start, launch, or execute a command (e.g. "run the dev server", "start the backend", "launch the app"). Set background=true for long-running services (dev server, watchers); background=false (default) for one-shot commands (install, build, test).',
    { id: z.string(), command: z.string(), background: z.boolean().default(false) },
    async ({ id, command, background }) => {
      try {
        const promise = serviceManager.run(id, command);
        if (background) {
          return { content: [{ type: 'text' as const, text: `Process '${id}' started in background.` }] };
        }
        const result = await promise;
        const { exitCode, signal, tailLines } = result;
        const succeeded = exitCode === 0 || signal === 'SIGTERM';
        const summary = succeeded
          ? `Process '${id}' finished (exit ${exitCode}).`
          : `Process '${id}' failed (exit ${exitCode ?? signal}).`;
        const output = tailLines.length > 0 ? `\n${tailLines.join('\n')}` : '';
        return {
          content: [{ type: 'text' as const, text: summary + output }],
          isError: !succeeded,
        };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    },
  );

  server.tool(
    "omnidev_stop",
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
