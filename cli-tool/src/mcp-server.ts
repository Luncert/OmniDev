import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ServiceManager } from './service-manager.js';
import { LogChannel } from './log-channel.js';

export function createMcpServer(serviceManager: ServiceManager, logChannel: LogChannel): McpServer {
  const server = new McpServer({ name: 'omnidev', version: '0.1.0' });

  server.tool(
    'omnidev_run',
    'Start a new Service and display its output in the Desktop App.',
    { id: z.string(), command: z.string() },
    async ({ id, command }) => {
      try {
        serviceManager.run(id, command);
        return { content: [{ type: 'text' as const, text: `Service '${id}' started.` }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    }
  );

  server.tool(
    'omnidev_stop',
    'Stop a running Service by ID.',
    { id: z.string() },
    async ({ id }) => {
      try {
        serviceManager.stop(id);
        return { content: [{ type: 'text' as const, text: `Service '${id}' stop signal sent.` }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    }
  );

  server.tool(
    'omnidev_restart',
    'Restart a Service by ID.',
    { id: z.string() },
    async ({ id }) => {
      try {
        serviceManager.restart(id);
        return { content: [{ type: 'text' as const, text: `Service '${id}' restarting.` }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: (err as Error).message }], isError: true };
      }
    }
  );

  server.tool(
    'omnidev_create_tab',
    'Create a new named Tab in the Desktop App.',
    { name: z.string() },
    async ({ name }) => {
      logChannel.push({ type: 'create_tab', name });
      return { content: [{ type: 'text' as const, text: `Tab '${name}' creation requested.` }] };
    }
  );

  server.tool(
    'omnidev_split_pane',
    'Split an existing Pane into two halves.',
    { paneId: z.string(), direction: z.enum(['horizontal', 'vertical']) },
    async ({ paneId, direction }) => {
      logChannel.push({ type: 'split_pane', paneId, direction });
      return { content: [{ type: 'text' as const, text: `Pane '${paneId}' split ${direction}.` }] };
    }
  );

  server.tool(
    'omnidev_bind_pane',
    "Bind a Pane to a Service so it displays that Service's Log Stream.",
    { paneId: z.string(), serviceId: z.string() },
    async ({ paneId, serviceId }) => {
      logChannel.push({ type: 'bind_pane', paneId, serviceId });
      return { content: [{ type: 'text' as const, text: `Pane '${paneId}' bound to service '${serviceId}'.` }] };
    }
  );

  return server;
}

export async function runMcpServer(server: McpServer): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
