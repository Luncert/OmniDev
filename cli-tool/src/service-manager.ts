import { spawn, ChildProcess } from 'child_process';
import { appendFileSync, mkdirSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { EventEmitter } from 'events';

export type ServiceState = 'running' | 'stopped' | 'crashed';

interface ServiceEntry {
  process: ChildProcess | null;
  state: ServiceState;
  startedAt: number;
  command: string;
}

export interface LogEvent {
  type: 'log';
  serviceId: string;
  line: string;
}

export interface StateEvent {
  type: 'state';
  serviceId: string;
  state: ServiceState;
  timestamp: number;
  command?: string;
  snapshot?: boolean;
}

export interface RunResult {
  exitCode: number | null;
  signal: string | null;
  tailLines: string[];
}

export interface StartupOptions {
  readyPattern?: RegExp;
  timeoutMs?: number;
}

export type StartupStatus = 'ready' | 'timeout' | 'crashed';

export interface StartupResult {
  status: StartupStatus;
  lines: string[];
}

export interface ServiceManager {
  on(event: 'log', listener: (e: LogEvent) => void): this;
  on(event: 'state', listener: (e: StateEvent) => void): this;
  emit(event: 'log', e: LogEvent): boolean;
  emit(event: 'state', e: StateEvent): boolean;
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM') {
  try {
    if (child.pid !== undefined) process.kill(-child.pid, signal);
  } catch { /* already exited */ }
}

export class ServiceManager extends EventEmitter {
  readonly #services = new Map<string, ServiceEntry>();

  #spawnService(id: string, command: string): { exitPromise: Promise<RunResult> } {
    const existing = this.#services.get(id);
    if (existing?.state === 'running') {
      throw new Error(`Service '${id}' is already running`);
    }

    const child = spawn(command, { shell: true, env: process.env, detached: true });
    const entry: ServiceEntry = { process: child, state: 'running', startedAt: Date.now(), command };
    this.#services.set(id, entry);

    this.emit('state', { type: 'state', serviceId: id, state: 'running', timestamp: Date.now(), command });

    const tail: string[] = [];
    this.#tails.set(id, tail);
    const TAIL_SIZE = 20;

    const emitLines = (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n')) {
        if (line) {
          this.emit('log', { type: 'log', serviceId: id, line });
          tail.push(line);
          if (tail.length > TAIL_SIZE) tail.shift();
        }
      }
    };
    child.stdout?.on('data', emitLines);
    child.stderr?.on('data', emitLines);

    const exitPromise = new Promise<RunResult>((resolve) => {
      child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
        const state: ServiceState = code === 0 || signal === 'SIGTERM' ? 'stopped' : 'crashed';
        entry.state = state;
        entry.process = null;
        this.emit('state', { type: 'state', serviceId: id, state, timestamp: Date.now() });
        if (state === 'crashed') {
          try {
            const eventsDir = join(homedir(), '.omnidev');
            mkdirSync(eventsDir, { recursive: true });
            appendFileSync(
              join(eventsDir, 'events.jsonl'),
              JSON.stringify({ type: 'exit', serviceId: id, state, exitCode: code, signal, timestamp: Date.now() }) + '\n'
            );
          } catch { /* non-fatal */ }
        }
        resolve({ exitCode: code, signal, tailLines: [...tail] });
      });
    });

    return { exitPromise };
  }

  run(id: string, command: string): Promise<RunResult> {
    const { exitPromise } = this.#spawnService(id, command);
    return exitPromise;
  }

  runAndWaitForReady(id: string, command: string, opts: StartupOptions = {}): Promise<StartupResult> {
    const { readyPattern, timeoutMs = 10_000 } = opts;
    this.#spawnService(id, command);

    const collected: string[] = [];

    return new Promise<StartupResult>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout>;

      const settle = (result: StartupResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.removeListener('log', onLog);
        this.removeListener('state', onState);
        resolve(result);
      };

      const onLog = (e: LogEvent) => {
        if (e.serviceId !== id) return;
        collected.push(e.line);
        if (readyPattern?.test(e.line)) {
          settle({ status: 'ready', lines: [...collected] });
        }
      };

      const onState = (e: StateEvent) => {
        if (e.serviceId !== id) return;
        if (e.state === 'crashed' || e.state === 'stopped') {
          settle({ status: 'crashed', lines: [...collected] });
        }
      };

      timer = setTimeout(() => {
        settle({ status: 'timeout', lines: [...collected] });
      }, timeoutMs);

      this.on('log', onLog);
      this.on('state', onState);
    });
  }

  stop(id: string): void {
    const entry = this.#services.get(id);
    if (!entry) throw new Error(`Service '${id}' not found`);
    if (!entry.process) throw new Error(`Service '${id}' is not running`);
    killGroup(entry.process);
  }

  restart(id: string, command?: string): void {
    const entry = this.#services.get(id);
    const cmd = entry?.command ?? command;
    if (!cmd) throw new Error(`Service '${id}' not found`);
    if (entry?.process) {
      entry.process.once('exit', () => { void this.run(id, cmd); });
      killGroup(entry.process);
    } else {
      void this.run(id, cmd);
    }
  }

  getTailLines(id: string): string[] {
    if (!this.#services.has(id)) throw new Error(`Service '${id}' not found`);
    return this.#tails.get(id) ?? [];
  }

  listServices(): Array<{ id: string; state: ServiceState; command: string; startedAt: number }> {
    return Array.from(this.#services.entries()).map(([id, entry]) => ({
      id,
      state: entry.state,
      command: entry.command,
      startedAt: entry.startedAt,
    }));
  }

  stopAll(): Promise<void> {
    const waits: Promise<void>[] = [];
    for (const [, entry] of this.#services) {
      if (entry.process) {
        const child = entry.process;
        waits.push(new Promise<void>((resolve) => {
          child.once('exit', () => resolve());
          killGroup(child);
        }));
      }
    }
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
    return Promise.race([Promise.all(waits).then(() => {}), timeout]);
  }

  getSnapshot(): Array<StateEvent | LogEvent> {
    const events: Array<StateEvent | LogEvent> = [];
    for (const [id, entry] of this.#services) {
      events.push({
        type: 'state',
        serviceId: id,
        state: entry.state,
        timestamp: entry.startedAt,
        command: entry.command,
        snapshot: true,
      });
      for (const line of this.#tails.get(id) ?? []) {
        events.push({ type: 'log', serviceId: id, line });
      }
    }
    return events;
  }

  readonly #tails = new Map<string, string[]>();
}
