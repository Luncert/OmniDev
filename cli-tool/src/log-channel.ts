import http from 'http';
import { LogEvent, StateEvent } from './service-manager.js';

type OmniDevEvent = LogEvent | StateEvent | Record<string, unknown>;

const DESKTOP_HOST = 'localhost';
const DESKTOP_PORT = 7002;
const MAX_BUFFER = 1000;

export class LogChannel {
  readonly #buffer: string[] = [];
  readonly #instanceId: string;
  #req: http.ClientRequest | null = null;
  #connected = false;
  #connecting = false;

  onConnect?: () => void;

  constructor(instanceId: string) {
    this.#instanceId = instanceId;
    this.#tryConnect();
    setInterval(() => this.push({ type: 'heartbeat' }), 3000);
  }

  push(event: OmniDevEvent): void {
    const json = JSON.stringify({ ...event, instanceId: this.#instanceId });
    if (this.#connected && this.#req) {
      try {
        this.#req.write(`data: ${json}\n\n`);
        return;
      } catch {
        this.#connected = false;
        this.#req = null;
      }
    }
    this.#buffer.push(json);
    if (this.#buffer.length > MAX_BUFFER) this.#buffer.shift();
  }

  #tryConnect(): void {
    if (this.#connecting || this.#connected) return;
    this.#connecting = true;

    const req = http.request(
      {
        hostname: DESKTOP_HOST,
        port: DESKTOP_PORT,
        path: '/events',
        method: 'POST',
        headers: { 'Content-Type': 'text/event-stream', 'Transfer-Encoding': 'chunked' },
      },
      (res) => {
        this.#connecting = false;
        if (res.statusCode === 200) {
          this.#connected = true;
          this.#req = req;
          this.#flush();
          res.on('end', () => this.#onDisconnect());
          res.resume();
        }
      }
    );
    req.on('error', () => {
      this.#connecting = false;
      this.#connected = false;
      this.#req = null;
      setTimeout(() => this.#tryConnect(), 2000);
    });
    req.flushHeaders();
  }

  #flush(): void {
    for (const json of this.#buffer) {
      try {
        this.#req!.write(`data: ${json}\n\n`);
      } catch {
        return;
      }
    }
    this.#buffer.length = 0;
    this.onConnect?.();
  }

  #onDisconnect(): void {
    this.#connected = false;
    this.#req = null;
    setTimeout(() => this.#tryConnect(), 2000);
  }
}
