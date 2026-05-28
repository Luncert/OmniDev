# Log Renderer 风险评审

> 审查范围：`LogRenderer.tsx` / `ansi.ts` / `store.ts`（日志渲染相关路径）
> 日期：2026-05-26

---

## Bug 1 — autoScroll 写入 `scrollTop` 使用计算值而非真实值（高）

**位置：** `LogRenderer.tsx:37`

```ts
// 当前
containerRef.scrollTop = total;   // total = props.lines.length * ROW_HEIGHT

// jump-to-bottom 按钮的做法
containerRef.scrollTop = containerRef.scrollHeight;
```

**问题：**
`total` 是虚拟高度的估算值（行数 × `ROW_HEIGHT`），不包含 `padding: 6px 10px` 以及 `log-separator` 元素的实际高度（`10px + 3px*2 = 16px`，比普通行 `18px` 少）。每当日志里有 separator，`total` 就会偏低，导致 autoScroll 没有真正滚到底，用户会看到日志卡在距底部若干像素的位置，且浏览器尚未完成重排时也会有单帧闪烁。

**修复：** 改用 `containerRef.scrollTop = containerRef.scrollHeight`。

---

## Bug 2 — `log-separator` 高度与 `ROW_HEIGHT` 不一致导致窗口偏移（高）

**位置：** `LogRenderer.tsx:22-26` + `App.css:292-297`

```css
.log-separator { height: 10px; margin: 3px 0; }  /* 实际占 16px */
```

虚拟滚动的 `startIdx / endIdx` 假设每一行（包括 separator）高度均为 `ROW_HEIGHT = 18`，但 separator 实际只占 16px。随着 separator 数量增加（每次重启插入一条），`topPadRef` 和 `bottomPadRef` 的高度计算误差逐步累积，最终导致：

- 可见窗口与真实渲染内容错位
- 滚动到某段时出现空白或重叠

**修复方案（二选一）：**
1. 将 separator 高度改为 `18px`，与 `ROW_HEIGHT` 一致（最简单）。
2. 在虚拟滚动计算时区分普通行与 separator 的高度（需改为变高度虚拟列表）。

---

## Bug 3 — `lines.shift()` 截断后 `startIdx` 越界（中）

**位置：** `store.ts:121` + `LogRenderer.tsx:22`

```ts
if (svc.lines.length > 10000) svc.lines.shift();
```

当缓冲区从前端移除一行时，`props.lines` 长度不变（还是 10000），但所有行的语义索引整体前移了 1。此时：

- `scrollTop` 保持不变 → `startIdx()` 计算结果不变
- 但实际 `visibleLines()` 对应的内容已经错位了一行

**症状：** 日志量超过 10000 行后，滚动位置偶尔会跳动一行，或在顶部出现残影。

**修复：** 使用环形缓冲区（ring buffer）或在移除行时同步将 `scrollTop` 减去 `ROW_HEIGHT`。

---

## Bug 4 — `createEffect` 每次新行都会强制写 `scrollTop`（中）

**位置：** `LogRenderer.tsx:29-39`

`createEffect` 依赖 `props.lines.length`（通过 `total`）和 `autoScroll()`。每来一行新日志，如果 `autoScroll` 为 true，就会写 `containerRef.scrollTop`。这意味着：

- 高频日志场景（例如 1000 行/秒）会每帧多次触发 DOM 写入
- 写 `scrollTop` 会强制浏览器同步重排（layout thrashing）
- 与 `onScroll` 回调形成读写交错，可能导致浏览器反复回流

**修复：** 使用 `requestAnimationFrame` 节流，或改用 `scrollIntoView` + `IntersectionObserver` 观察最后一个元素。

---

## Bug 5 — `parseAnsi` 对空行返回 `[{ text: "" }]` 而非空数组（低）

**位置：** `ansi.ts:52`

```ts
return spans.length > 0 ? spans : [{ text: line }];
```

当 `line === ""` 时，返回 `[{ text: "" }]`，渲染为一个空 `<span>`。虽然视觉上没问题，但会在 `log-line` 内生成不必要的 DOM 节点。日志量大时积少成多，略微增加内存和 GC 压力。

**修复：** 加特判 `if (!line) return [{ text: "" }]` 或保持一致地返回 `[{ text: line }]`（当前行为是正确的，只需确认意图）。

---

## Bug 6 — `visibleLines()` 使用 `.map()` 而非 `<For>`，Solid.js 无法复用 DOM 节点（低）

**位置：** `LogRenderer.tsx:67`

```tsx
{visibleLines().map((line, localI) => { ... })}
```

Solid.js 的 `<For>` 组件会按 key 复用 DOM 节点；`.map()` 每次都重新创建全部元素。当滚动发生时，`visibleLines()` 更新 → 全部可见行重建，而不是仅替换进出窗口的行。对于 OVERSCAN=20、可见行~40 的场景，每次滚动会销毁并重建约 40-80 个 DOM 节点。

**修复：** 改用 `<For each={visibleLines()}>` 并以 `data-idx` 作为 key（需将 `localI` 映射到全局 index）。

---

---

## Bug 7 — `pre-wrap` 长行折叠破坏 `ROW_HEIGHT` 不变量，导致 `topPadHeight` 近底部时向后跳（高）

**位置：** `App.css` `.log-line` + `virtualWindow.ts` `computeWindow`

### 背景：行高固定约定

`computeWindow` 的全部数学建立在"每条日志行在 DOM 中恰好占 `ROW_HEIGHT = 18px`"这一不变量上：

```
topPadHeight = startIdx × ROW_HEIGHT
scrollHeight ≈ lineCount × ROW_HEIGHT
```

**行高固定的含义**：一条逻辑日志行（`lines[i]`）被渲染为一个 `.log-line` 元素，无论该元素在视觉上折成几个 CSS 行，其高度都必须恒为 `ROW_HEIGHT (18px)`。折行后每个视觉行高度一致，但整个 `.log-line` 元素的总高度是 `N × ROW_HEIGHT`（N 为折行数）。

### 当前 CSS 的实际行为

```css
.log-line {
  white-space: pre-wrap;   /* 空白保留；超宽内容自动折行 */
  word-break: break-all;   /* 任意字符处换行 */
}
```

当一条日志行的内容宽度超过容器时，浏览器会将其折成多个视觉行。折行后该 `.log-line` 元素的实际高度变为 `N × 18px`（N ≥ 2）。这使得：

```
实际 scrollHeight >> lineCount × ROW_HEIGHT
```

### 症状

在 `autoScroll` 模式下，`computeWindow` 用以下公式估算 `scrollTop`：

```ts
const st = Math.max(0, lineCount * ROW_HEIGHT - clientHeight);
```

这个值远小于真实的 `scrollHeight - clientHeight`，导致 `startIdx` 被低估——`topPadHeight` 计算出的值比实际需要的小数千像素。用户观察到的现象：**从顶部向下滚动，快到底部时 `topPadHeight` 会从 4000+ 突然跳回 3000+**，内容位置发生明显跳变。

### 为何不能切换为横向滚动

LogRenderer 的核心要求是**对长行进行自动折行**，不允许横向滚动。`white-space: pre-wrap; word-break: break-all` 是必须保留的。

### 根本修复方向：变高度虚拟滚动

彻底解决此问题需要将 `computeWindow` 从固定行高模型改为变高度模型：

1. **测量每行实际高度**：用 `ResizeObserver` 或在渲染后读取 `offsetHeight`，为每条 `lines[i]` 记录其真实像素高度（考虑折行）。
2. **维护累积偏移表**：`offsets[i] = Σ heights[0..i-1]`，在行内容或容器宽度变化时增量更新。
3. **二分查找可见窗口**：用 `scrollTop` 在 `offsets` 中二分定位 `startIdx`，用 `scrollTop + clientHeight` 定位 `endIdx`。
4. **`topPadHeight = offsets[startIdx]`**（不再是 `startIdx × ROW_HEIGHT`）。

这是一次较大的重构，实现成本高，暂不展开。

### 修复方案（已实施，2026-05-28）

在 `LogRenderer.tsx` 中引入两个可变数组：

- `rowHeights[i]`：lines[i] 的实测像素高度，默认 `ROW_HEIGHT`，由行级 `ResizeObserver` 更新。
- `rowOffsets[i]`：累积偏移表，`rowOffsets[lineCount]` 即估算总滚动高度。

`win()` 中 autoScroll 模式的锚定公式由：

```ts
const st = Math.max(0, lineCount * ROW_HEIGHT - ch);
```

改为：

```ts
const st = Math.max(0, rowOffsets[lineCount] - ch);
```

`computeWindow` 被替换为 `computeVarWindow`，用 `binarySearchOffset(offsets, scrollTop - OVERSCAN_PX)` 二分定位 `startIdx`，`topPadHeight = offsets[startIdx]`。`ResizeObserver` 在每批测量结束后增量重建 `rowOffsets`，并通过 `measureVersion` 信号触发 `win()` 重新计算。

---

## 风险汇总

| # | 位置 | 严重性 | 类型 | 一句话描述 |
|---|------|--------|------|-----------|
| 1 | `LogRenderer.tsx:37` | 高 | 逻辑错误 | autoScroll 使用虚拟高度而非真实 scrollHeight，无法精确滚底 |
| 2 | `LogRenderer.tsx:22-26` | 高 | 假设违背 | separator 高度 16px ≠ ROW_HEIGHT 18px，窗口计算累积偏移 |
| 3 | `store.ts:121` | 中 | 状态不同步 | shift() 截断后滚动索引与内容错位 |
| 4 | `LogRenderer.tsx:36-38` | 中 | 性能 | 高频日志下每行都触发 DOM 重排 |
| 5 | `ansi.ts:52` | 低 | 细节 | 空行生成多余 span，无实际视觉影响 |
| 6 | `LogRenderer.tsx:67` | 低 | 性能 | `.map()` 阻止 Solid 的 DOM 节点复用 |
| 7 | `virtualWindow.ts` + `App.css` | ✅ 已修复 | 已知限制→已解决 | pre-wrap 折行使实际 scrollHeight 远大于 lineCount×ROW_HEIGHT，近底部时 topPadHeight 向后跳 |
