/**
 * Full-stack integration tests for OmniDev CLI Tool + Desktop App.
 *
 * Prerequisites: Desktop App must be running on port 7001.
 * Run: npm test
 *
 * Each test uses a unique Service ID (suffixed with Date.now()) so tests
 * never interfere with each other and no teardown is needed.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { execSync, spawn } from "child_process";

const OMNIDEV = "/Users/I507145/bin/omnidev";
const API = "http://localhost:7001";

// ── helpers ──────────────────────────────────────────────────────────────────

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Run omnidev CLI synchronously (for non-streaming commands). */
function cli(args: string): string {
  return execSync(`${OMNIDEV} ${args}`, { encoding: "utf8" });
}

/** Run omnidev CLI, expecting a non-zero exit. Returns stderr+stdout. */
function cliFail(args: string): string {
  try {
    execSync(`${OMNIDEV} ${args} 2>&1`, { encoding: "utf8" });
    throw new Error("Expected command to fail but it succeeded");
  } catch (e: any) {
    return e.stdout ?? e.message;
  }
}

/**
 * Start a Service in background (fire-and-forget — omnidev run streams, so
 * we spawn it detached and return immediately). Returns a cleanup function
 * that kills the streaming child process.
 */
function runBackground(id: string, command: string): () => void {
  const child = spawn(OMNIDEV, ["run", id, command], {
    detached: false,
    stdio: "ignore",
  });
  return () => { try { child.kill(); } catch {} };
}

/** Poll until the Service reaches the expected state (max 3s). */
async function waitForState(id: string, state: string, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const services: any[] = JSON.parse(cli("list"));
    const svc = services.find((s) => s.id === id);
    if (svc?.state === state) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Service "${id}" did not reach state "${state}" within ${timeoutMs}ms`);
}

// ── pre-flight ────────────────────────────────────────────────────────────────

beforeAll(() => {
  try {
    const res = execSync(`curl -sf ${API}/services`, { encoding: "utf8" });
    JSON.parse(res); // must be valid JSON
  } catch {
    throw new Error(
      `Desktop App is not running on port 7001. Launch OmniDev before running integration tests.`
    );
  }
});

// ── tests ─────────────────────────────────────────────────────────────────────

describe("omnidev list", () => {
  it("returns a JSON array when App is online", () => {
    const out = cli("list");
    expect(() => JSON.parse(out)).not.toThrow();
    expect(Array.isArray(JSON.parse(out))).toBe(true);
  });
});

describe("omnidev run", () => {
  it("starts a long-running Service and list shows it as running", async () => {
    const id = uid("run-long");
    const cleanup = runBackground(id, "sleep 60");
    try {
      await waitForState(id, "running");
      const services: any[] = JSON.parse(cli("list"));
      const svc = services.find((s) => s.id === id);
      expect(svc).toBeDefined();
      expect(svc.state).toBe("running");
      expect(svc.command).toBe("sleep 60");
    } finally {
      cleanup();
    }
  });

  it("running duplicate Service ID replaces the existing one (still running)", async () => {
    const id = uid("run-dup");
    const cleanup1 = runBackground(id, "sleep 60");
    try {
      await waitForState(id, "running");
      // Second run with same ID — API reuses the slot, clears log, keeps running
      const cleanup2 = runBackground(id, "sleep 120");
      try {
        await waitForState(id, "running");
        const services: any[] = JSON.parse(cli("list"));
        const svc = services.find((s) => s.id === id);
        expect(svc?.state).toBe("running");
        // New command is reflected
        expect(svc?.command).toBe("sleep 120");
      } finally {
        cleanup2();
      }
    } finally {
      cleanup1();
    }
  });
});

describe("omnidev output", () => {
  it("returns log lines after Service has produced output", async () => {
    const id = uid("out");
    const cleanup = runBackground(id, `sh -c "echo line1 && echo line2 && sleep 60"`);
    try {
      await waitForState(id, "running");
      // Give the process a moment to write output
      await new Promise((r) => setTimeout(r, 300));
      const out = cli(`output ${id}`);
      expect(out).toMatch(/line1/);
      expect(out).toMatch(/line2/);
    } finally {
      cleanup();
    }
  });

  it("returns last N lines with -n flag", async () => {
    const id = uid("out-n");
    const cleanup = runBackground(
      id,
      `sh -c "for i in 1 2 3 4 5; do echo line\$i; done; sleep 60"`
    );
    try {
      await waitForState(id, "running");
      await new Promise((r) => setTimeout(r, 500));
      const out = cli(`output ${id} -n 2`);
      const lines = out.trim().split("\n").filter(Boolean);
      expect(lines.length).toBeLessThanOrEqual(2);
    } finally {
      cleanup();
    }
  });
});

describe("omnidev stop", () => {
  it("stops a running Service and state becomes stopped", async () => {
    const id = uid("stop");
    const cleanup = runBackground(id, "sleep 60");
    try {
      await waitForState(id, "running");
      cli(`stop ${id}`);
      await waitForState(id, "stopped");
      const services: any[] = JSON.parse(cli("list"));
      expect(services.find((s) => s.id === id)?.state).toBe("stopped");
    } finally {
      cleanup();
    }
  });
});

describe("omnidev restart", () => {
  it("restarts a stopped Service and state becomes running", async () => {
    const id = uid("restart");
    const cleanup = runBackground(id, "sleep 60");
    try {
      await waitForState(id, "running");
      cli(`stop ${id}`);
      await waitForState(id, "stopped");
      cli(`restart ${id}`);
      await waitForState(id, "running");
    } finally {
      cleanup();
    }
  });

  it("restarts with a new command", async () => {
    const id = uid("restart-cmd");
    const cleanup = runBackground(id, "sleep 60");
    try {
      await waitForState(id, "running");
      cli(`stop ${id}`);
      await waitForState(id, "stopped");
      cli(`restart ${id} -c "sleep 120"`);
      await waitForState(id, "running");
      const services: any[] = JSON.parse(cli("list"));
      expect(services.find((s) => s.id === id)?.command).toBe("sleep 120");
    } finally {
      cleanup();
    }
  });
});

describe("Service lifecycle — natural exit", () => {
  it("short-lived command ends with state stopped", async () => {
    const id = uid("short");
    const cleanup = runBackground(id, `echo done`);
    try {
      await waitForState(id, "stopped", 5000);
    } finally {
      cleanup();
    }
  });
});

describe("Service lifecycle — crash", () => {
  it("nonexistent command results in state crashed", async () => {
    const id = uid("crash");
    const cleanup = runBackground(id, "nonexistent-command-xyz-abc");
    try {
      await waitForState(id, "crashed", 5000);
    } finally {
      cleanup();
    }
  });
});
