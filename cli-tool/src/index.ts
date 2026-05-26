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

function shutdown() {
  serviceManager.stopAll();
  // Give SIGTERM handlers ~500 ms to flush state events before we exit
  setTimeout(() => process.exit(0), 500);
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
// stdio close = Claude Code exited (MCP transport disconnected)
process.stdin.once('close', shutdown);

startControlChannel(serviceManager);

const mcpServer = createMcpServer(serviceManager, logChannel);
await runMcpServer(mcpServer);
