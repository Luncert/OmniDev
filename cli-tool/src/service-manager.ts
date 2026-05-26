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
}

export interface ServiceManager {
  on(event: 'log', listener: (e: LogEvent) => void): this;
  on(event: 'state', listener: (e: StateEvent) => void): this;
  emit(event: 'log', e: LogEvent): boolean;
  emit(event: 'state', e: StateEvent): boolean;
}

export class ServiceManager extends EventEmitter {
  readonly #services = new Map<string, ServiceEntry>();

  run(id: string, command: string): void {
    const existing = this.#services.get(id);
    if (existing?.state === 'running') {
      throw new Error(`Service '${id}' is already running`);
    }

    const child = spawn(command, { shell: true, env: process.env });
    const entry: ServiceEntry = { process: child, state: 'running', startedAt: Date.now(), command };
    this.#services.set(id, entry);

    this.emit('state', { type: 'state', serviceId: id, state: 'running', timestamp: Date.now() });

    const emitLines = (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n')) {
        if (line) this.emit('log', { type: 'log', serviceId: id, line });
      }
    };
    child.stdout?.on('data', emitLines);
    child.stderr?.on('data', emitLines);

    child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      const state: ServiceState = code === 0 || signal === 'SIGTERM' ? 'stopped' : 'crashed';
      entry.state = state;
      entry.process = null;
      this.emit('state', { type: 'state', serviceId: id, state, timestamp: Date.now() });
    });
  }

  stop(id: string): void {
    const entry = this.#services.get(id);
    if (!entry) throw new Error(`Service '${id}' not found`);
    if (!entry.process) throw new Error(`Service '${id}' is not running`);
    entry.process.kill('SIGTERM');
  }

  restart(id: string): void {
    const entry = this.#services.get(id);
    if (!entry) throw new Error(`Service '${id}' not found`);
    const { command } = entry;
    if (entry.process) {
      entry.process.once('exit', () => this.run(id, command));
      entry.process.kill('SIGTERM');
    } else {
      this.run(id, command);
    }
  }
}
