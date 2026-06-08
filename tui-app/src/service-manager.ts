import { spawn, type Subprocess } from "bun"
import {
  upsertService,
  appendLine,
  setServiceState,
  setServiceTab,
  ensureTab,
  store,
  type Service,
} from "./store"

interface RunningProcess {
  proc: Subprocess
  broadcast: Set<(line: string) => void>
}

const processes = new Map<string, RunningProcess>()

export async function spawnService(
  id: string,
  command: string,
  tabName?: string,
): Promise<string> {
  if (processes.has(id)) {
    const existing = store.services[id]
    if (existing?.state === "running") {
      throw new Error(`Service '${id}' is already running`)
    }
  }

  if (tabName) {
    ensureTab(tabName)
  }

  upsertService(id, command)

  if (tabName) {
    setServiceTab(id, tabName)
  }

  const proc = spawn(["sh", "-c", command], {
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
  })

  const broadcast = new Set<(line: string) => void>()
  processes.set(id, { proc, broadcast })

  const readStream = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder()
    let buffer = ""
    const reader = stream.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          appendLine(id, line)
          for (const cb of broadcast) cb(line)
        }
      }
      if (buffer) {
        appendLine(id, buffer)
        for (const cb of broadcast) cb(buffer)
      }
    } finally {
      reader.releaseLock()
    }
  }

  Promise.all([
    readStream(proc.stdout as ReadableStream<Uint8Array>),
    readStream(proc.stderr as ReadableStream<Uint8Array>),
  ]).then(async () => {
    const exitCode = await proc.exited
    const state = exitCode === 0 ? "stopped" : "crashed"
    setServiceState(id, state, exitCode)
    const exitLine = exitCode === 0
      ? `\x1b[2m[exited 0]\x1b[0m`
      : `\x1b[31m[crashed: exit ${exitCode}]\x1b[0m`
    appendLine(id, exitLine)
    for (const cb of broadcast) cb(exitLine)
    broadcast.clear()
    processes.delete(id)
  })

  return id
}

export function stopService(id: string) {
  const running = processes.get(id)
  if (!running) throw new Error(`Service '${id}' is not running`)
  running.proc.kill()
  setServiceState(id, "stopped")
}

export function stopAll() {
  for (const [id, { proc }] of processes) {
    proc.kill()
    setServiceState(id, "stopped")
  }
  processes.clear()
}

export function restartService(id: string, command?: string) {
  const svc = store.services[id]
  if (!svc) throw new Error(`Service '${id}' not found`)
  const cmd = command ?? svc.command
  const running = processes.get(id)
  if (running) {
    running.proc.kill()
    processes.delete(id)
  }
  return spawnService(id, cmd)
}

export function listServices(): Service[] {
  return Object.values(store.services)
}

export function getOutput(id: string, lines: number): string[] {
  const svc = store.services[id]
  if (!svc) throw new Error(`Service '${id}' not found`)
  return svc.lines.slice(-lines)
}

export function subscribeLogs(
  id: string,
  onLine: (line: string) => void,
): () => void {
  const running = processes.get(id)
  if (!running) return () => {}
  running.broadcast.add(onLine)
  return () => running.broadcast.delete(onLine)
}
