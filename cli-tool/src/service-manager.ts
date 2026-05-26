import { spawn, ChildProcess } from 'child_process';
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
}

export interface RunResult {
  exitCode: number | null;
  signal: string | null;
  tailLines: string[];  // last N lines of output (stdout+stderr combined)
}

export interface ServiceManager {
  on(event: 'log', listener: (e: LogEvent) => void): this;
  on(event: 'state', listener: (e: StateEvent) => void): this;
  emit(event: 'log', e: LogEvent): boolean;
  emit(event: 'state', e: StateEvent): boolean;
}

export class ServiceManager extends EventEmitter {
  readonly #services = new Map<string, ServiceEntry>();

  run(id: string, command: string): Promise<RunResult> {
    const existing = this.#services.get(id);
    if (existing?.state === 'running') {
      throw new Error(`Service '${id}' is already running`);
    }

    const child = spawn(command, { shell: true, env: process.env });
    const entry: ServiceEntry = { process: child, state: 'running', startedAt: Date.now(), command };
    this.#services.set(id, entry);

    this.emit('state', { type: 'state', serviceId: id, state: 'running', timestamp: Date.now(), command });

    const tail: string[] = [];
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

    return new Promise((resolve) => {
      child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
        const state: ServiceState = code === 0 || signal === 'SIGTERM' ? 'stopped' : 'crashed';
        entry.state = state;
        entry.process = null;
        this.emit('state', { type: 'state', serviceId: id, state, timestamp: Date.now() });
        resolve({ exitCode: code, signal, tailLines: [...tail] });
      });
    });
  }

  stop(id: string): void {
    const entry = this.#services.get(id);
    if (!entry) throw new Error(`Service '${id}' not found`);
    if (!entry.process) throw new Error(`Service '${id}' is not running`);
    entry.process.kill('SIGTERM');
  }

  restart(id: string, command?: string): void {
    const entry = this.#services.get(id);
    const cmd = entry?.command ?? command;
    if (!cmd) throw new Error(`Service '${id}' not found`);
    if (entry?.process) {
      entry.process.once('exit', () => { void this.run(id, cmd); });
      entry.process.kill('SIGTERM');
    } else {
      void this.run(id, cmd);
    }
  }
}
