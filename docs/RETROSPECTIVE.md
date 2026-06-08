# OmniDev v1 技术回顾

> 写于 2026-05-28。这是一份给未来自己看的文档，目的是在几个月后能快速恢复上下文，并从这次项目中提取可复用的工程经验。

---

## 一、项目是什么

OmniDev 解决的问题是：**Claude Code 能帮你跑项目，但你看不清每个服务在干什么，也不知道谁挂了。**

用一句话描述系统：一个 macOS 菜单栏应用，让 AI Agent（Claude Code）通过 CLI 命令启动和管理本地服务，同时在 GUI 里实时展示每个服务的日志和状态。

核心使用场景：

```
Claude Code                 OmniDev Desktop App
    │                              │
    ├─ omnidev run Backend/api "npm start"
    ├─ omnidev run Backend/worker "npm run worker"
    │                              │
    │                       ┌──────────────┐
    │                       │  Backend     │
    │                       │ ┌──────────┐ │
    │                       │ │ api logs │ │
    │                       │ ├──────────┤ │
    │                       │ │ worker   │ │
    │                       │ └──────────┘ │
    │                       └──────────────┘
    ├─ omnidev list  →  [{ id: "api", state: "running" }, ...]
    └─ omnidev stop api
```

---

## 二、系统架构

### 三层结构

```
┌─────────────────────────────────────────────────────┐
│  Desktop App (Tauri)                                │
│  ┌─────────────────┐    ┌──────────────────────────┐│
│  │  Rust Backend   │    │  SolidJS Frontend        ││
│  │  ServiceManager │◄──►│  store.ts + LogRenderer  ││
│  │  HTTP API :7001 │    │  Tab / Pane layout       ││
│  └────────┬────────┘    └──────────────────────────┘│
│           │ Tauri events (omnidev://event)           │
└───────────┼─────────────────────────────────────────┘
            │ HTTP
┌───────────┴──────────────┐
│  Go CLI Tool (omnidev)   │
│  stateless, single req   │
└──────────────────────────┘
            │ invoked by
┌───────────┴──────────────┐
│  Claude Code / shell     │
└──────────────────────────┘
```

### 关键设计决策：CLI Tool 无状态

CLI Tool（Go）每次调用只发一个 HTTP 请求，然后退出。它没有自己的状态、没有 daemon、没有 socket。

**为什么这样设计：** Claude Code 是通过 shell 命令和外部世界交互的。如果 CLI Tool 是有状态的 daemon，Claude Code 就需要管理它的生命周期。无状态 HTTP 客户端让 CLI Tool 对 Claude Code 来说和 `curl` 没有区别——只要 Desktop App 在跑，CLI Tool 随时可以调用。

**代价：** `omnidev run` 是流式 SSE——CLI Tool 需要保持连接直到进程退出。这是唯一的"有状态"情形，但它是 HTTP 长连接而非 daemon，随时可以 Ctrl-C 断开。

### 关键设计决策：Tauri 事件总线

Rust 后端不直接操作前端 DOM，而是通过 `app.emit("omnidev://event", payload)` 把所有状态变更广播给前端。前端的 `events.ts` 统一监听并分发到 `store.ts`。

**好处：** Rust 侧不需要知道前端的任何细节，前端也不需要轮询。两侧通过一个事件协议解耦。

**事件类型：**

| type | 含义 |
|------|------|
| `log` | 一行新日志（serviceId + line） |
| `state` | Service 状态变更（running/stopped/crashed） |
| `state` + `snapshot: true` | 应用重新连接时的初始状态快照 |
| `ensure_tab` | 确保某个 Tab 存在并把 Service 放进去 |
| `reset` | Desktop App 重启，清空前端状态 |

---

## 三、Service Manager（Rust）

`ServiceManager` 是整个后端的核心，用 `Arc<Mutex<HashMap<String, ServiceEntry>>>` 管理所有 Service 的生命周期。

### 进程启动

```rust
cmd.arg("-c").arg(&command)
cmd.process_group(0);  // Unix: 新进程组，SIGTERM 能整组杀掉
```

用 `sh -c` 包裹命令，支持 shell 语法（管道、环境变量等）。`process_group(0)` 是关键——让子进程和它启动的所有子孙进程形成一个进程组，`kill(-pgid, SIGTERM)` 能一次性杀干净。

### 双流 Reader

stdout 和 stderr 各起一个线程，用 `BufReader` 逐行读，读到一行就：
1. push 进 `svc.lines`（上限 10000 行，超出从头删）
2. `app.emit("omnidev://event")` 通知前端
3. 如果有 SSE 发送者，写入 SSE 流

### 停止 vs Crash 的区分

```rust
let new_state = if svc.stopping || exit_code == 0 {
    ServiceState::Stopped
} else {
    ServiceState::Crashed
};
```

`stopping` flag 在调用 `stop()` 时设为 `true`。进程退出时检查这个 flag：主动停止 → Stopped，意外退出且非 0 → Crashed。

### Restart 的实现

Restart 不是"停了再起"两步，而是原子的：在 kill 之前把 `restart_command` 存进 ServiceEntry，进程退出的 wait 线程检测到这个字段后直接重新 spawn，跳过 Stopped 事件的发射。这避免了前端短暂看到 "stopped" 状态的闪烁。

### ANSI Strip

所有日志行在存储前先经过 `strip_ansi()` 清洗。最初这个逻辑在前端（TypeScript），后来迁移到 Rust。

**迁移原因：** 前端的 `parseAnsi` 用 `RegExp` + `g` flag 有全局状态问题（`lastIndex` 在多次调用间复用），在 WebKit 上出现了解析错误。Rust 侧的字节级状态机更可靠，同时让前端只处理纯文本，关注点分离更清晰。

`strip_ansi` 手写状态机，处理：
- CSI 序列（`ESC[...m` 颜色、移动光标等）
- OSC 序列（`ESC]...BEL` 标题设置等）
- C1 控制字符（0x9B）
- CR（`\r`）

---

## 四、Go CLI Tool

整个 CLI 只有一个文件 `cmd/root.go`，用 Cobra 定义命令。

```go
const apiBase = "http://127.0.0.1:7001"
```

无配置文件，无环境变量，硬编码 localhost:7001。**设计哲学：** 极简，Claude Code 用它就像用 curl 一样，不需要配置。

### `run` 命令的 Tab 语法

```go
if idx := strings.Index(path, "/"); idx >= 0 {
    tabName = path[:idx]
    serviceID = path[idx+1:]
}
```

`omnidev run "Backend/api" "npm start"` 中，CLI 解析第一个参数里的 `/`，把 tabName 和 serviceID 分开传给 API。这个约定让 Claude Code 可以用一条命令同时创建 Tab 并分组 Service。

### SSE 流的消费

```go
for scanner.Scan() {
    line := scanner.Text()
    if !strings.HasPrefix(line, "data: ") { continue }
    // 解析 JSON，输出 log，遇到 exit 事件退出
}
```

SSE 协议是纯文本，`bufio.Scanner` 逐行读，过滤 `data:` 前缀后解析 JSON。`exit` 事件携带 `exitCode`，非 0 时 `os.Exit(exitCode)` 传递退出码，让 Claude Code 能感知到命令是否成功。

---

## 五、前端状态管理

### SolidJS Store

```typescript
const [state, setState] = createStore<AppState>({
  tabs: [...],
  services: {},
  connectionStatus: "disconnected",
});
```

选 SolidJS 而非 React 的原因：细粒度响应式。每个 `service.state` 变化只更新对应的 DOM 节点，不触发整棵树重渲染。对于实时日志这种高频更新场景，这个差异很显著。

### Service 的 `instanceId`

每次 Desktop App 启动时生成一个新的 `instanceId`（UUID）并通过 `reset` 事件广播。前端检测到 `instanceId` 变化时清空旧状态——这处理了 App 重启后前端残留旧 Service 数据的问题。

### `snapshot` 事件

当前端刚连上（或重连）时，Rust 侧发送当前所有 Service 的 `state` 事件，带 `snapshot: true`。前端对 snapshot 事件的处理与普通状态变更不同：snapshot 不追加 history 条目，只是同步当前状态。

---

## 六、Log Renderer — 虚拟滚动的演进

这是整个项目技术含量最高的部分，前后经历了四次演进。

### 背景约束

- 日志行数可达数万条，不能全部渲染进 DOM
- CSS 必须保留 `white-space: pre-wrap; word-break: break-all`（日志需要折行，不允许横向滚动）
- autoScroll：当用户在底部时，新日志来了自动滚到底；向上滚动时停止 autoScroll

### 第一版：固定行高，`lineCount × ROW_HEIGHT`

```typescript
// startIdx = scrollTop / ROW_HEIGHT（向下取整）
// topPadHeight = startIdx × ROW_HEIGHT
// bottomPadHeight = (lineCount - endIdx) × ROW_HEIGHT
```

最简单的实现。**问题：** `pre-wrap` 导致长行折成 N 个视觉行，实际 `scrollHeight >> lineCount × ROW_HEIGHT`。autoScroll 用 `lineCount × ROW_HEIGHT` 估算 scrollTop，远小于真实值，用户滚到接近底部时 `topPadHeight` 会向后跳变。

### 第二版：移除 `bottomPadHeight`

一个临时修复：把 `bottomPadHeight` 设为 0，让真实 DOM 内容作为底部锚点，避免 scrollHeight 不稳定导致的弹跳。**代价：** `endIdx = lineCount`，每次滚动都渲染从 startIdx 到末尾的所有行，越滚越慢。

### 第三版：ResizeObserver 测量每行高度（事后测量）

```typescript
// 每个 .log-line 元素挂一个 ResizeObserver
// 测量到新高度 → 更新 rowOffsets → 触发 win() 重计算
```

**问题：** 测量是在 DOM 渲染之后，每次快速滚动会先显示旧的 rowOffsets 渲染一帧，再用新测量值更新——导致快速滚动时视区出现空白。另外，对 5万行日志挂 5万个 ResizeObserver 的开销本身也很大。

### 第四版（最终方案）：Canvas `measureText` 离线预计算

```typescript
// lineLayout.ts
const ctx = new OffscreenCanvas(1, 1).getContext("2d");
ctx.font = "13px ui-monospace, SFMono-Regular, Menlo, monospace";

function _measureHeight(line: string): number {
  const expanded = line.split("\t").join(TAB_SPACES);  // tab展开
  const w = ctx.measureText(expanded).width;
  const rows = Math.max(1, Math.ceil(w / availableWidth));
  return rows * ROW_HEIGHT;
}
```

**核心思路：** 在渲染之前就知道每行的高度。`OffscreenCanvas.measureText()` 使用和 CSS 相同的字体引擎测量文本宽度，算出折行数，乘以 `ROW_HEIGHT` 得到高度。

**为什么可行：**
- 等宽字体（monospace）：所有 ASCII 字符宽度相同，CJK 字符宽度是 ASCII 的 2 倍——`measureText` 自动处理
- `line-height: 18px` 是固定的：折行数 × 18 = 精确高度
- Tab 需要手动展开为空格（`split("\t").join(spaces)`），因为 Canvas 不处理 tab

**数据结构：**
```
rowHeights[i]  = lines[i] 的像素高度（18 的倍数）
rowOffsets[i]  = Σ rowHeights[0..i-1]
rowOffsets[0]  = 0
rowOffsets[N]  = 总高度
```

**增量更新：** 新行 append 时只计算新增部分；容器宽度变化时 `rebuildAll` 全量重建（O(N)，但宽度变化低频）。

### 虚拟窗口计算：二分查找

```typescript
// 找 startIdx：offsets 中最大的 i 使得 offsets[i] <= scrollTop - OVERSCAN_PX
function binarySearchOffset(offsets, targetPx): number {
  let lo = 0, hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= targetPx) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function computeVarWindow({ scrollTop, clientHeight, lineCount, offsets }) {
  const startIdx = max(0, binarySearchOffset(offsets, max(0, scrollTop - OVERSCAN_PX)));
  const endIdx = min(lineCount, binarySearchOffset(offsets, scrollTop + clientHeight + OVERSCAN_PX) + 1);
  const bottomPadHeight = offsets[lineCount] - offsets[endIdx];
  return { startIdx, endIdx, topPadHeight: offsets[startIdx], bottomPadHeight };
}
```

`OVERSCAN_PX = 20 × 18 = 360px`：上下各预渲染 360px 的内容，快速滚动时不会出现空白。

### autoScroll 的锚点修正

```typescript
// 之前（错的）
const st = lineCount * ROW_HEIGHT - clientHeight;

// 之后（对的）
const st = layout.totalHeight - clientHeight;  // layout.totalHeight = rowOffsets[lineCount]
```

用实测总高度而非估算值作为 autoScroll 的 scrollTop，消除了接近底部时的跳变。

---

## 七、TextMate 语法高亮 + LRU 缓存

日志行用 `vscode-textmate` + `vscode-oniguruma`（WASM）做语法高亮，自定义 `log-lang.xml` 语法规则匹配时间戳、日志级别、路径等。

### LRU 缓存

```typescript
const CACHE_MAX = 2000;
const hlCache = new Map<string, HighlightSpan[]>();

export function highlightLine(line: string): HighlightSpan[] {
  const cached = hlCache.get(line);
  if (cached) return cached;
  // ... 计算 ...
  if (hlCache.size >= CACHE_MAX) hlCache.delete(hlCache.keys().next().value!);
  hlCache.set(line, spans);
  return spans;
}
```

**为什么需要：** 日志里有大量重复行（心跳、轮询、stack frame）。没有缓存时，每次滚动都对可见的每一行重新 tokenize，TextMate + WASM 的开销在 50000 行时会导致明显卡顿。

**为什么用 Map 实现 LRU：** ES2015 的 `Map` 保证插入顺序，`keys().next().value` 就是最旧的 key。上限 2000 条约占 2MB 内存。

---

## 八、测试策略

### 单元测试（Vitest）

- `virtualWindow.test.ts`：`binarySearchOffset` 和 `computeVarWindow` 的边界条件
- `store.test.ts`：Service 状态转换、history 追加逻辑
- `errorDetector.test.ts`：错误块检测的正则

### Benchmark（Playwright）

`benchmark/log-renderer.bench.ts` 在真实浏览器里注入 1k/10k/50k 行，测量：
- 注入耗时
- DOM 节点数（验证虚拟滚动没有渲染全部行）
- autoScroll drift（应 ≤ 4px）
- 滚动渲染耗时：逐步滚动 20 个采样点，用 `requestAnimationFrame` 计时（min/avg/p95/max）
- 大跨度跳转耗时：模拟拖拽滚动条，每次跳跃 ≥30% 的滚动范围

### 集成测试（Vitest + child_process）

`src/integration/cli.test.ts` 直接调用 `omnidev` CLI，对运行中的 Desktop App 做端到端测试：

- `list` 返回合法 JSON
- `run` 启动后 state = running
- 重复 run 同 ID：替换现有 Service
- `output` 能读到实际输出
- `output -n` 行数限制
- `stop` → state = stopped
- `restart` → state = running
- `restart -c` 新命令生效
- 短命令自然退出 → state = stopped
- 不存在的命令 → state = crashed

**运行前提：** Desktop App 必须在 port 7001 上运行（`beforeAll` 里会检查并报错）。

---

## 九、经验总结

### 1. 先测量，再渲染

虚拟滚动的空白问题根源是"边渲染边测量"。`OffscreenCanvas.measureText` 的核心价值不是"更快"，而是"在渲染发生之前就知道答案"。把测量和渲染解耦，消除了一大类时序 bug。

### 2. 用实际 DOM 值，不用估算值

几个 bug 的共同根源：用 `lineCount * ROW_HEIGHT` 代替 `containerRef.scrollHeight`，或者用 `client/scrollHeight` 代替 `layout.totalHeight`。只要有真实值可用，就不要用估算值。

### 3. 状态机要显式，不要靠 exit code 猜意图

Stopped vs Crashed 的区分用 `stopping` flag 而不是只看 exit code，因为 exit code 0 不总是"正常"，exit code 非 0 也可能是主动停止导致的。显式 flag 比猜测 exit code 更可靠。

### 4. 把不纯的逻辑推到边界

ANSI strip 从前端迁到 Rust 侧，让前端只处理干净的纯文本。这不只是"分工合理"，而是消除了一大类因为 ANSI 字节和 Unicode 字节偏移不一致导致的 span mapping bug。

### 5. 无状态 CLI = 免费的可组合性

Go CLI Tool 无状态的决定，让它可以被任何工具调用——不只是 Claude Code，也包括 shell 脚本、cron job、测试框架。测试代码里用 `execSync("omnidev list")` 就和在终端里手动测没有区别。
