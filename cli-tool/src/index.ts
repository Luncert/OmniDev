import { ServiceManager } from './service-manager.js';
import { LogChannel } from './log-channel.js';
import { startControlChannel } from './control-channel.js';
import { createMcpServer, runMcpServer } from './mcp-server.js';

const serviceManager = new ServiceManager();
const logChannel = new LogChannel();

serviceManager.on('log', (event) => logChannel.push(event));
serviceManager.on('state', (event) => logChannel.push(event));

logChannel.onConnect = () => {
  for (const event of serviceManager.getSnapshot()) {
    logChannel.push(event);
  }
};

startControlChannel(serviceManager);

const mcpServer = createMcpServer(serviceManager, logChannel);
await runMcpServer(mcpServer);
