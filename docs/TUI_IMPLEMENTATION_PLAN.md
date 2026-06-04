# OmniDev TUI 实施计划

## 背景

用 opentui（Zig 核心 + TypeScript 绑定）创建 Desktop App 的终端平替，支持无 GUI 环境（SSH、headless server）。TUI 版与 Desktop App 互斥运行，共享同一套 CLI Tool 契约。

## 设计决策摘要

| 维度 | 决策 |
|------|------|
| **定位** | 并行于 Desktop App 的独立 TUI 版本，互斥运行 |
| **运行模式** | 长驻进程，`omnidev tui` 启动 |
| **数据来源** | 独立管理 Service 进程，不依赖 Desktop App |
| **API 契约** | 暴露同样的 HTTP API（port 7001），CLI Tool 无感知切换 |
| **目录** | `tui-app/` 平级目录，独立 Bun 项目 |
| **技术栈** | opentui + `@opentui/solid` + Bun，全 TypeScript |
| **端口冲突** | 报错退出，提示用户关闭 Desktop App |
| **布局模型** | 复刻 Tab/Pane 模型（与 Desktop App 一致） |
| **Popover** | 不做（GUI 特性，TUI 无对应物） |
| **Log 渲染** | 直接用 opentui `<scrollbox>`，不移植 LineLayout |
| **ANSI 支持** | 假设 opentui 原生支持，实测再定 |
| **Log 滚动** | 智能跟随：底部时 auto-follow，向上滚动后锁定 |
| **键盘快捷键** | 见下方键盘设计 |
| **Crash 行为** | 停止不重启，TUI 红色高亮 crashed 状态 |

## 键盘设计

| 按键 | 行为 |
|------|------|
| `↑` / `k` | 向上滚动当前 Pane |
| `↓` / `j` | 向下滚动当前 Pane |
| `G` | 跳到底部，恢复 follow 模式 |
| `Ctrl+←/→/↑/↓` | 切换 Pane 焦点（空间方位） |
| `Tab` | 循环切换 Pane 焦点（备选） |
| `Ctrl+1..9` | 切换到对应 Tab |
| `q` / `Ctrl+C` | 退出 TUI（停止所有 Service） |

## API 契约（与 Desktop App 完全一致）

TUI 版实现与 `desktop-app/src-tauri/src/api.rs` 相同的端点：

```
POST /services/run          { id, command, tab? }  → SSE stream
POST /services/:id/stop
POST /services/:id/restart  { command? }
GET  /services              → service list
GET  /services/:id/output   ?lines=N → { lines[] }
POST /tabs                  { name }
POST /panes/:id/split       { direction }
POST /panes/:id/bind        { process_id }
```

## 目录结构

```
tui-app/
├── package.json
├── bunfig.toml
├── tsconfig.json
├── src/
│   ├── index.tsx          # 入口：检查端口、启动 HTTP server、render UI
│   ├── server.ts          # HTTP API server（Hono）
│   ├── service-manager.ts # Service 进程管理（child_process）
│   ├── store.ts           # SolidJS 响应式状态（tabs、panes、services）
│   └── ui/
│       ├── App.tsx        # 根组件：Tab bar + 当前 Tab 的 Pane 网格
│       ├── TabBar.tsx     # 顶部 Tab 切换栏
│       ├── PaneGrid.tsx   # 当前 Tab 的 Pane 布局（flexbox）
│       └── LogPane.tsx    # 单个 Pane：scrollbox + 智能跟随逻辑
```

## 实施阶段

### 阶段 1 — 项目脚手架

**目标**：跑通 opentui Hello World，确认 Bun + @opentui/solid 环境可用。

- 创建 `tui-app/` 目录，初始化 `bun init`
- 安装 `@opentui/solid`、`solid-js`、`hono`
- 配置 `tsconfig.json`（`jsxImportSource: "@opentui/solid"`）
- 配置 `bunfig.toml`（preload `@opentui/solid/preload`）
- 写 `src/index.tsx`：渲染一个 `<box><text>OmniDev TUI</text></box>`
- 验证：`bun src/index.tsx` 显示文字，`Ctrl+C` 退出

**验收**：Hello World 在终端正常显示。

---

### 阶段 2 — Service Manager

**目标**：能在 TUI 进程内启动/停止子进程，捕获 stdout/stderr。

- 实现 `ServiceManager` 类：
  - `spawn(id, command)` — 启动子进程，捕获输出到内存 buffer（最多 10000 行）
  - `stop(id)` — SIGTERM 子进程
  - `restart(id, command?)` — stop + spawn
  - `list()` — 返回所有 service 状态
  - `getOutput(id, lines)` — 返回最近 N 行
  - crash 检测：进程退出码非 0 → state = "crashed"
- 实现 `store.ts`：SolidJS `createStore` 管理 tabs/panes/services 响应式状态
- 验证：写一个临时测试脚本，spawn `ping localhost`，确认能捕获输出

**验收**：ServiceManager 能启动进程、捕获输出、检测 crash。

---

### 阶段 3 — HTTP API Server

**目标**：暴露与 Desktop App 完全相同的 7001 API，CLI Tool 可无缝切换。

- 实现 `server.ts`（Hono）：
  - `POST /services/run` — 调用 ServiceManager.spawn，返回 SSE stream
  - `POST /services/:id/stop`
  - `POST /services/:id/restart`
  - `GET /services`
  - `GET /services/:id/output`
  - `POST /tabs` — 创建 Tab（更新 store）
  - `POST /panes/:id/split` — 分割 Pane（更新 store）
  - `POST /panes/:id/bind` — 绑定 Pane 到 Service（更新 store）
- 在 `index.tsx` 启动时检查 7001 是否被占用，如占用则打印错误退出
- 验证：`bun src/index.tsx` 后，`curl http://localhost:7001/services` 返回 `[]`

**验收**：`omnidev list` 能连接 TUI 进程并返回结果。

---

### 阶段 4 — TUI 基础布局

**目标**：渲染 Tab bar + Pane 网格，能用键盘切换 Tab 和 Pane 焦点。

- 实现 `TabBar.tsx`：显示所有 Tab 名称，高亮当前 Tab
- 实现 `PaneGrid.tsx`：flexbox 均分布局当前 Tab 的所有 Pane
- 实现 `LogPane.tsx`：占位符文本（"No service bound"）
- 实现 `App.tsx`：组合上述组件，注册键盘事件：
  - `Ctrl+1..9` 切换 Tab
  - `Ctrl+方向键` 切换 Pane 焦点
  - `Tab` 循环切换 Pane 焦点
  - `q` 退出
- 验证：手动通过 `curl` 创建 Tab 和 Pane，TUI 界面刷新显示

**验收**：能看到 Tab bar，多个 Pane 并排，键盘切换 Tab/Pane 有视觉反馈。

---

### 阶段 5 — Log Stream 渲染

**目标**：Pane 内实时显示绑定 Service 的 Log Stream，智能跟随。

- 在 `LogPane.tsx` 实现：
  - 从 store 读取绑定 Service 的 `lines[]`
  - 用 `<scrollbox>` 渲染日志行
  - 智能跟随逻辑：`following` 信号，新行追加时如果 `following=true` 则滚到底
  - 用户按 `↑`/`k` 时设 `following=false`；按 `G` 时设 `following=true` 并滚到底
- Service 状态显示：顶部状态栏显示 service id + state（running/stopped/crashed）
- crashed 状态用红色高亮
- 验证：`omnidev run backend "ping localhost"` 后，TUI 内对应 Pane 实时显示输出

**验收**：Log Stream 实时追加，向上滚动锁定位置，`G` 恢复跟随。

---

### 阶段 6 — CLI Tool 集成（`omnidev tui` 子命令）

**目标**：在现有 Go CLI Tool 里增加 `omnidev tui` 子命令，启动 TUI 进程。

- 在 `go-cli/cmd/` 增加 `tui.go`：
  - 定位 `tui-app/` 目录（相对于 binary 或通过环境变量 `OMNIDEV_TUI_PATH`）
  - 执行 `bun <tui-app-path>/src/index.tsx`
  - 将 stdin/stdout/stderr 透传（TUI 接管终端）
- 验证：`omnidev tui` 启动后终端被 TUI 接管

**验收**：`omnidev tui` 可以正常启动和退出。

---

### 阶段 7 — 端到端验收测试

**目标**：完整模拟 Claude Code 使用场景。

验收场景：
1. `omnidev tui` 启动，显示空白界面
2. `omnidev run backend/server "node server.js"` — TUI 出现 backend tab，server pane，实时日志
3. 向上滚动查看历史日志，然后按 `G` 恢复跟随
4. `omnidev run backend/worker "node worker.js"` — pane 分割，两个 service 并排
5. 杀掉 server 进程 — TUI 显示 crashed（红色）
6. `omnidev restart server` — service 重启，日志继续
7. `q` 退出 TUI

---

## 风险与待确认项

| 风险 | 处理方式 |
|------|---------|
| opentui `<scrollbox>` 的滚动 API 不足以实现智能跟随 | 阶段 5 实测，必要时用绝对定位 + 手动滚动控制 |
| opentui 不原生解析 ANSI 转义码 | 阶段 5 实测，降级方案：用 `strip-ansi` 去色 |
| Bun `child_process` 在某些 shell 环境下行为差异 | 阶段 2 实测多种命令类型 |
| `omnidev tui` 定位 `tui-app/` 路径在打包后失效 | 阶段 6 用环境变量 `OMNIDEV_TUI_PATH` 作为 escape hatch |

## 验证方式（每阶段）

每阶段完成后需提交：
1. 改了哪些文件
2. 实现了什么
3. 如何手动验证（具体命令）
