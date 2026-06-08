import { test } from "@playwright/test";
import { ROW_HEIGHT, OVERSCAN } from "../src/virtualWindow";

const SIZES = [1_000, 10_000, 50_000];
const SCROLL_SAMPLES = 20; // number of scroll positions to sample for render-time measurement

function makeLines(count: number): string[] {
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    lines.push(`[${String(i).padStart(6, "0")}] log line content — timestamp ${Date.now()} extra padding text`);
  }
  return lines;
}

// Wait for Solid reactive updates + rAF auto-scroll to settle
async function waitForRender(page: import("@playwright/test").Page) {
  await page.waitForTimeout(100);
}

/**
 * Measure how long it takes for the DOM to update after a scroll position
 * change. Runs SCROLL_SAMPLES scroll positions spread across the content,
 * measures time from scrollTop assignment to the next rAF callback (which
 * fires after the browser has committed layout + paint for that frame).
 * Returns { min, avg, max, p95 } in milliseconds.
 */
async function measureScrollRenderTime(
  page: import("@playwright/test").Page,
  lineCount: number,
): Promise<{ min: number; avg: number; max: number; p95: number }> {
  return page.evaluate(
    ({ lineCount, samples, rowHeight }) => {
      return new Promise<{ min: number; avg: number; max: number; p95: number }>((resolve) => {
        const el = document.querySelector(".log-renderer") as HTMLElement;
        const totalHeight = el.scrollHeight;
        const results: number[] = [];
        let i = 0;

        function next() {
          if (i >= samples) {
            results.sort((a, b) => a - b);
            const sum = results.reduce((s, v) => s + v, 0);
            resolve({
              min: Math.round(results[0] * 100) / 100,
              avg: Math.round((sum / results.length) * 100) / 100,
              max: Math.round(results[results.length - 1] * 100) / 100,
              p95: Math.round(results[Math.floor(results.length * 0.95)] * 100) / 100,
            });
            return;
          }
          // Spread samples evenly from 5% to 95% of scroll range to avoid
          // edge effects at top/bottom.
          const frac = 0.05 + (i / (samples - 1)) * 0.9;
          const target = Math.floor(frac * (totalHeight - el.clientHeight));
          const t0 = performance.now();
          el.scrollTop = target;
          // rAF fires after the browser has performed layout + paint for this
          // frame, giving us the true time from scroll to visible update.
          requestAnimationFrame(() => {
            results.push(performance.now() - t0);
            i++;
            // Small gap between samples so scroll events don't pile up.
            setTimeout(next, 16);
          });
        }

        next();
      });
    },
    { lineCount, samples: SCROLL_SAMPLES, rowHeight: ROW_HEIGHT },
  );
}

/**
 * Measure render time for large-jump scrolls (simulates dragging the scrollbar
 * across a large distance). Each sample jumps from one random position to
 * another that is at least 30% of the total scroll range away, then waits for
 * the next rAF to measure how long the DOM update takes.
 */
async function measureJumpScrollRenderTime(
  page: import("@playwright/test").Page,
  lineCount: number,
): Promise<{ min: number; avg: number; max: number; p95: number }> {
  return page.evaluate(
    ({ samples }) => {
      return new Promise<{ min: number; avg: number; max: number; p95: number }>((resolve) => {
        const el = document.querySelector(".log-renderer") as HTMLElement;
        const maxScroll = el.scrollHeight - el.clientHeight;
        const results: number[] = [];
        let i = 0;
        let current = 0;

        function next() {
          if (i >= samples) {
            results.sort((a, b) => a - b);
            const sum = results.reduce((s, v) => s + v, 0);
            resolve({
              min: Math.round(results[0] * 100) / 100,
              avg: Math.round((sum / results.length) * 100) / 100,
              max: Math.round(results[results.length - 1] * 100) / 100,
              p95: Math.round(results[Math.floor(results.length * 0.95)] * 100) / 100,
            });
            return;
          }
          // Jump to a position that is at least 30% of scroll range away from
          // current position, alternating between forward and backward jumps.
          const minGap = maxScroll * 0.3;
          let target: number;
          if (current < maxScroll * 0.5) {
            // Jump forward to upper half
            target = Math.floor(maxScroll * (0.6 + Math.random() * 0.35));
          } else {
            // Jump backward to lower half
            target = Math.floor(maxScroll * (0.05 + Math.random() * 0.35));
          }
          // Ensure minimum gap
          if (Math.abs(target - current) < minGap) {
            target = current < maxScroll * 0.5 ? Math.floor(maxScroll * 0.8) : Math.floor(maxScroll * 0.1);
          }
          current = target;
          const t0 = performance.now();
          el.scrollTop = target;
          requestAnimationFrame(() => {
            results.push(performance.now() - t0);
            i++;
            setTimeout(next, 32); // 2 frames between jumps to let DOM settle
          });
        }

        next();
      });
    },
    { samples: SCROLL_SAMPLES, lineCount },
  );
}

for (const size of SIZES) {
  test(`benchmark: ${size.toLocaleString()} lines`, async ({ page }) => {
    await page.goto("/");

    // ── 1. 注入耗时 ──────────────────────────────────────────────────────────
    const lines = makeLines(size);
    const t0 = Date.now();
    await page.evaluate((ls) => (window as any).__bench.setLines(ls), lines);
    await waitForRender(page);
    const injectMs = Date.now() - t0;

    // ── 2. DOM 节点数（虚拟滚动验证）───────────────────────────────────────
    const domCount = await page.locator(".log-line, .log-separator").count();

    // ── 3. Auto-scroll 正确性 ─────────────────────────────────────────────
    const { scrollTop, scrollHeight, clientHeight } = await page.locator(".log-renderer").evaluate((el) => ({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    const autoScrollDrift = scrollHeight - scrollTop - clientHeight;

    // ── 4. 手动滚动到中间 ─────────────────────────────────────────────────
    const midScrollTop = Math.floor((size / 2) * ROW_HEIGHT);
    await page.locator(".log-renderer").evaluate(
      (el, st) => { el.scrollTop = st; },
      midScrollTop,
    );
    await waitForRender(page);

    // 4a. auto-scroll 应关闭
    const notAtBottomAfterScroll = await page.locator(".log-renderer").evaluate(
      (el) => el.scrollHeight - el.scrollTop - el.clientHeight > 4
    );

    // 4b. 视口内第一个可见行的 data-idx 应接近预期行号
    const firstVisibleIdx = await page.locator(".log-line, .log-separator").first().getAttribute("data-idx");
    const expectedFirstIdx = Math.max(0, Math.floor(midScrollTop / ROW_HEIGHT) - OVERSCAN);

    // ── 5. 从中间滚回底部，auto-scroll 应恢复 ────────────────────────────
    await page.locator(".log-renderer").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await waitForRender(page);
    const atBottomAfterReturn = await page.locator(".log-renderer").evaluate(
      (el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 4
    );

    // ── 6. 从中间滚回底部，验证 auto-scroll 恢复 ────────────────────────
    await page.locator(".log-renderer").evaluate(
      (el, st) => { el.scrollTop = st; },
      Math.floor(midScrollTop * 0.3),
    );
    await waitForRender(page);
    // Scroll to bottom programmatically (simulates jump-to-bottom action).
    await page.locator(".log-renderer").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await waitForRender(page);
    const { scrollTop: stAfterJump, scrollHeight: shAfterJump, clientHeight: chAfterJump } =
      await page.locator(".log-renderer").evaluate((el) => ({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
    const jumpDrift = shAfterJump - stAfterJump - chAfterJump;

    // ── 7. 滚动渲染耗时（逐步） ──────────────────────────────────────────
    // Scroll back to middle first so samples span the full content range.
    await page.locator(".log-renderer").evaluate((el, st) => { el.scrollTop = st; }, midScrollTop);
    await waitForRender(page);
    const renderTime = await measureScrollRenderTime(page, size);

    // ── 8. 大跨度跳转渲染耗时（模拟拖拽滚动条） ─────────────────────────
    await page.locator(".log-renderer").evaluate((el, st) => { el.scrollTop = st; }, midScrollTop);
    await waitForRender(page);
    const jumpRenderTime = await measureJumpScrollRenderTime(page, size);

    // ── 输出结果 ──────────────────────────────────────────────────────────
    console.log(`
=== Benchmark: ${size.toLocaleString()} lines ===
  注入耗时:              ${injectMs} ms
  DOM 节点数:            ${domCount}  (virtualized — expected ~${Math.ceil(clientHeight / ROW_HEIGHT) + OVERSCAN * 2})
  auto-scroll drift:     ${autoScrollDrift} px  (pass if ≤ 4)
  not-at-bottom (手动滚动后): ${notAtBottomAfterScroll ? "true ✓" : "false ✗"}
  firstVisibleIdx:       ${firstVisibleIdx}  (expected ≥ ${expectedFirstIdx})
  at-bottom (回到底部后): ${atBottomAfterReturn ? "true ✓" : "false ✗"}
  Jump to bottom drift:  ${jumpDrift} px  (pass if ≤ 4)
  滚动渲染耗时·逐步 (${SCROLL_SAMPLES} samples):
    min: ${renderTime.min} ms  avg: ${renderTime.avg} ms  p95: ${renderTime.p95} ms  max: ${renderTime.max} ms
  滚动渲染耗时·大跨度跳转 (${SCROLL_SAMPLES} samples, gap ≥ 30% scroll range):
    min: ${jumpRenderTime.min} ms  avg: ${jumpRenderTime.avg} ms  p95: ${jumpRenderTime.p95} ms  max: ${jumpRenderTime.max} ms
`);
  });
}
