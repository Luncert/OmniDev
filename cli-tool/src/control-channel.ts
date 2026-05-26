import http from 'http';
import { ServiceManager } from './service-manager.js';

const CONTROL_PORT = 7001;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function startControlChannel(serviceManager: ServiceManager): http.Server {
  const server = http.createServer((req, res) => {
    // preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS).end();
      return;
    }

    const match = req.url?.match(/^\/services\/([^/]+)\/(stop|restart)$/);
    if (!match || req.method !== 'POST') {
      res.writeHead(404, CORS_HEADERS).end();
      return;
    }
    const [, id, action] = match as [string, string, 'stop' | 'restart'];

    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      let command: string | undefined;
      try { command = JSON.parse(body)?.command; } catch { /* no body */ }
      try {
        if (action === 'stop') serviceManager.stop(id);
        else serviceManager.restart(id, command);
        res.writeHead(200, { ...CORS_HEADERS, 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.writeHead(400, { ...CORS_HEADERS, 'Content-Type': 'application/json' }).end(JSON.stringify({ error: msg }));
      }
    });
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      process.stderr.write(`[omnidev] Control Channel port ${CONTROL_PORT} in use, running without it\n`);
    } else {
      throw err;
    }
  });

  server.listen(CONTROL_PORT, '127.0.0.1', () => {
    process.stderr.write(`[omnidev] Control Channel on 127.0.0.1:${CONTROL_PORT}\n`);
  });

  return server;
}
