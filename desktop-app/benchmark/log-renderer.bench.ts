import { test } from "@playwright/test";
import { ROW_HEIGHT, OVERSCAN } from "../src/virtualWindow";

const SIZES = [1_000, 10_000, 50_000];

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
    const jumpButtonVisible = await page.locator(".jump-to-bottom").isVisible();

    // ── 4. 手动滚动到中间 ─────────────────────────────────────────────────
    const midScrollTop = Math.floor((size / 2) * ROW_HEIGHT);
    await page.locator(".log-renderer").evaluate(
      (el, st) => { el.scrollTop = st; },
      midScrollTop,
    );
    await waitForRender(page);

    // 4a. auto-scroll 应关闭，Jump 按钮应出现
    const jumpButtonAfterScroll = await page.locator(".jump-to-bottom").isVisible();

    // 4b. 视口内第一个可见行的 data-idx 应接近预期行号
    const firstVisibleIdx = await page.locator(".log-line, .log-separator").first().getAttribute("data-idx");
    const expectedFirstIdx = Math.max(0, Math.floor(midScrollTop / ROW_HEIGHT) - OVERSCAN);

    // ── 5. 从中间滚回底部，auto-scroll 应恢复 ────────────────────────────
    await page.locator(".log-renderer").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await waitForRender(page);
    const jumpButtonAfterReturnToBottom = await page.locator(".jump-to-bottom").isVisible();

    // ── 6. 点击 Jump to bottom（从中间出发）─────────────────────────────
    await page.locator(".log-renderer").evaluate(
      (el, st) => { el.scrollTop = st; },
      Math.floor(midScrollTop * 0.3),
    );
    await waitForRender(page);
    await page.locator(".jump-to-bottom").click();
    await waitForRender(page);
    const { scrollTop: stAfterJump, scrollHeight: shAfterJump, clientHeight: chAfterJump } =
      await page.locator(".log-renderer").evaluate((el) => ({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
    const jumpDrift = shAfterJump - stAfterJump - chAfterJump;

    // ── 输出结果 ──────────────────────────────────────────────────────────
    console.log(`
=== Benchmark: ${size.toLocaleString()} lines ===
  注入耗时:              ${injectMs} ms
  DOM 节点数:            ${domCount}  (virtualized — expected ~${Math.ceil(clientHeight / ROW_HEIGHT) + OVERSCAN * 2})
  auto-scroll drift:     ${autoScrollDrift} px  (pass if ≤ 4)
  Jump 按钮（注入后）:   ${jumpButtonVisible ? "visible ✗" : "hidden ✓"}
  Jump 按钮（手动滚动后）: ${jumpButtonAfterScroll ? "visible ✓" : "hidden ✗"}
  firstVisibleIdx:       ${firstVisibleIdx}  (expected ≥ ${expectedFirstIdx})
  Jump 按钮（回到底部后）: ${jumpButtonAfterReturnToBottom ? "visible ✗" : "hidden ✓"}
  Jump to bottom drift:  ${jumpDrift} px  (pass if ≤ 4)
`);
  });
}
