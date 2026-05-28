import { describe, it, expect } from "vitest";
import { detectErrorLines } from "./errorDetector";

// ── helpers ──────────────────────────────────────────────────────────────────
function indices(lines: string[]): number[] {
  return [...detectErrorLines(lines)].sort((a, b) => a - b);
}

// ── Python standard traceback ─────────────────────────────────────────────────
describe("Python traceback", () => {
  const PYTHON_TB = [
    "2026-05-28 09:15:10 INFO some normal log",              // 0 — not error
    "Traceback (most recent call last):",                    // 1 ← start
    '  File "/app/foo.py", line 42, in bar',                // 2
    "    do_something()",                                    // 3
    "ValueError: something went wrong",                     // 4 ← final
    "2026-05-28 09:15:11 INFO next normal log",             // 5 — not error
  ];

  it("marks lines 1–4 as error", () => {
    expect(indices(PYTHON_TB)).toEqual([1, 2, 3, 4]);
  });
});

// ── Python ExceptionGroup traceback ──────────────────────────────────────────
describe("Python ExceptionGroup traceback", () => {
  const lines = [
    "  + Exception Group Traceback (most recent call last):", // 0 ← start
    '  |   File "/app/agent.py", line 298, in stream',       // 1
    "  |     async with sap_toolset:",                        // 2
    "  |                ^^^^^^^^^^^",                         // 3
    "  | ExceptionGroup: unhandled errors in a TaskGroup",   // 4
    "  +-+---------------- 1 ----------------",               // 5 — separator (blank-ish)
    "    | Traceback (most recent call last):",               // 6 ← nested start
    '    |   File "/app/handler.py", line 10, in handle',    // 7
    "    |     await something()",                            // 8
    "    | ValueError: inner error",                         // 9
    "normal log line",                                        // 10 — not error
  ];

  it("marks lines 0–9 as error", () => {
    expect(indices(lines)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

// ── Java exception ────────────────────────────────────────────────────────────
describe("Java exception", () => {
  const lines = [
    "[INFO] Starting application",                            // 0
    "Exception in thread \"main\" java.lang.NullPointerException: msg", // 1 ← start
    "\tat com.example.Foo.bar(Foo.java:42)",                 // 2
    "\tat com.example.Main.main(Main.java:10)",              // 3
    "Caused by: java.io.IOException: reason",                // 4
    "\tat com.example.IO.read(IO.java:7)",                   // 5
    "\t... 3 more",                                          // 6
    "[INFO] After exception",                                 // 7
  ];

  it("marks lines 1–6 as error", () => {
    expect(indices(lines)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

// ── Node.js / TypeScript error ────────────────────────────────────────────────
describe("Node.js error", () => {
  const lines = [
    "Server listening on port 3000",                          // 0
    "TypeError: Cannot read properties of undefined",         // 1 ← start
    "    at Object.<anonymous> (/app/index.js:5:3)",          // 2
    "    at Module._compile (node:internal/modules:1376:14)", // 3
    "    at Object.Module._extensions (node:internal:1398:10)", // 4
    "",                                                        // 5 — blank, ends block
    "Next normal log",                                         // 6
  ];

  it("marks lines 1–4 as error (blank line ends block)", () => {
    expect(indices(lines)).toEqual([1, 2, 3, 4]);
  });
});

// ── Multiple independent blocks ───────────────────────────────────────────────
describe("multiple independent blocks", () => {
  const lines = [
    "ok",                                                      // 0
    "Traceback (most recent call last):",                      // 1
    '  File "a.py", line 1, in f',                            // 2
    "ValueError: first",                                      // 3
    "ok",                                                      // 4
    "Traceback (most recent call last):",                      // 5
    '  File "b.py", line 2, in g',                            // 6
    "KeyError: 'second'",                                     // 7
    "ok",                                                      // 8
  ];

  it("marks both blocks independently", () => {
    expect(indices(lines)).toEqual([1, 2, 3, 5, 6, 7]);
  });
});

// ── Normal log — no false positives ──────────────────────────────────────────
describe("no false positives", () => {
  it("plain INFO log", () => {
    expect(indices(["2026-05-28 INFO all good", "DEBUG another line"])).toEqual([]);
  });

  it("URL with 'Error' in path does not trigger", () => {
    // BLOCK_START checks start-of-line, so a URL mid-line won't trigger
    expect(indices(["GET /api/getError 200 OK"])).toEqual([]);
  });
});
