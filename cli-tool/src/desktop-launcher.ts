import { spawn } from 'child_process';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DESKTOP_PORT = 7002;

// Relative path from cli-tool/src/ to the Tauri debug binary
const DEFAULT_BINARY = path.resolve(
  __dirname,
  '../../../desktop-app/src-tauri/target/debug/desktop-app'
);

function isDesktopRunning(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: 'localhost', port: DESKTOP_PORT, path: '/events', method: 'HEAD' },
      () => { req.destroy(); resolve(true); }
    );
    req.on('error', () => resolve(false));
    req.setTimeout(500, () => { req.destroy(); resolve(false); });
    req.end();
  });
}

let launching = false;

export async function ensureDesktopRunning(): Promise<{ launched: boolean }> {
  const running = await isDesktopRunning();
  if (running) return { launched: false };
  if (launching) return { launched: false };

  launching = true;
  const bin = process.env.OMNIDEV_DESKTOP_BIN ?? DEFAULT_BINARY;
  const child = spawn(bin, [], { stdio: 'ignore', detached: true });
  child.unref();
  child.on('error', () => { launching = false; });
  // Reset flag after a window long enough for the app to bind its port
  setTimeout(() => { launching = false; }, 10_000);

  return { launched: true };
}
