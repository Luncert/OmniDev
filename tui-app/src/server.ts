import { Hono } from "hono"
import { streamSSE } from "hono/streaming"
import {
  spawnService,
  stopService,
  restartService,
  listServices,
  getOutput,
  subscribeLogs,
} from "./service-manager"
import {
  store,
  ensureTab,
  splitPane,
  bindPaneToService,
} from "./store"

export function buildRouter(): Hono {
  const app = new Hono()

  app.post("/services/run", async (c) => {
    const body = await c.req.json<{ id: string; command: string; tab?: string }>()
    try {
      await spawnService(body.id, body.command, body.tab)
    } catch (e: unknown) {
      return c.json({ error: (e as Error).message }, 400)
    }

    return streamSSE(c, async (stream) => {
      const existing = getOutput(body.id, 10000)
      for (const line of existing) {
        await stream.writeSSE({ data: JSON.stringify({ type: "log", line }) })
      }

      await new Promise<void>((resolve) => {
        const unsub = subscribeLogs(body.id, async (line) => {
          await stream.writeSSE({ data: JSON.stringify({ type: "log", line }) })
        })

        const checkDone = setInterval(() => {
          const svc = store.services[body.id]
          if (svc && svc.state !== "running") {
            clearInterval(checkDone)
            unsub()
            stream.writeSSE({
              data: JSON.stringify({ type: "exit", exitCode: svc.state === "crashed" ? 1 : 0 }),
            }).then(resolve)
          }
        }, 200)
      })
    })
  })

  app.post("/services/:id/stop", (c) => {
    try {
      stopService(c.req.param("id"))
      return c.json({ ok: true })
    } catch (e: unknown) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })

  app.post("/services/:id/restart", async (c) => {
    const body = await c.req.json<{ command?: string }>().catch(() => ({}))
    try {
      await restartService(c.req.param("id"), body.command)
      return c.json({ ok: true })
    } catch (e: unknown) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })

  app.get("/services", (c) => {
    return c.json(listServices())
  })

  app.get("/services/:id/output", (c) => {
    const lines = parseInt(c.req.query("lines") ?? "50", 10)
    try {
      return c.json({ lines: getOutput(c.req.param("id"), lines) })
    } catch (e: unknown) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })

  app.post("/tabs", async (c) => {
    const body = await c.req.json<{ name: string }>()
    ensureTab(body.name)
    return c.json({ ok: true })
  })

  app.post("/panes/:id/split", async (c) => {
    const body = await c.req.json<{ direction: string }>()
    const newPaneId = splitPane(c.req.param("id"), body.direction)
    return c.json({ ok: true, paneId: newPaneId })
  })

  app.post("/panes/:id/bind", async (c) => {
    const body = await c.req.json<{ process_id: string }>()
    bindPaneToService(c.req.param("id"), body.process_id)
    return c.json({ ok: true })
  })

  return app
}

export async function checkPortFree(port: number): Promise<void> {
  try {
    const server = Bun.serve({ port, fetch: () => new Response("") })
    server.stop(true)
  } catch {
    console.error(`Error: Port ${port} is already in use.`)
    console.error("Is the Desktop App running? Close it before starting omnidev tui.")
    process.exit(1)
  }
}

export function startServer(port: number) {
  const router = buildRouter()
  return Bun.serve({
    port,
    idleTimeout: 0,
    fetch: router.fetch,
  })
}
