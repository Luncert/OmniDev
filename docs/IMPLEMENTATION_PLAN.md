# OmniDev MVP 实施计划

## 决策摘要

| 决策点 | 结论 |
|--------|------|
| MVP 范围 | 启动 Service + 显示 Log Stream + crash 检测 + 全部 6 个 MCP 工具 + Control Channel |
| Log Channel 协议 | SSE，Desktop App 监听 7002，CLI Tool 推送 |
| Control Channel | CLI Tool 监听固定端口 7001，接受 stop/restart |
| Log Buffer | CLI Tool 内存缓冲，每个 Service 最多 1000 行，Desktop App 上线后 flush |
| MCP 工具 | 全部 6 个：`omnidev_run` / `omnidev_stop` / `omnidev_restart` / `omnidev_create_tab` / `omnidev_split_pane` / `omnidev_bind_pane` |
| 布局默认行为 | `omnidev_run` 自动保证 Pane 可见；布局工具是可选的精细控制 |
| Log Renderer 集成 | 直接复制 Yurlog `buffer/` 源文件进 OmniDev（vendor 方式） |
| Service ID | 调用方（Claude Code）在 `omnidev_run` 时显式传入 |
| 重复 run 处理 | 返回错误："Service '{id}' is already running" |
| SSE 事件格式 | 统一 JSON：`{ type, serviceId, ... }`，两类事件走同一连接 |

## SSE 事件格式

```json
{ "type": "log",   "serviceId": "backend", "line": "Server started on :3000" }
{ "type": "state", "serviceId": "backend", "state": "running|stopped|crashed", "timestamp": 1234567890 }
```

## 实施阶段

### 阶段 1 — CLI Tool 骨架
- Node.js + MCP SDK 初始化
- 实现 `omnidev_run`：接收 `{ id, command }`，启动子进程，捕获 stdout/stderr
- 重复 ID 报错
- 推送 SSE log 事件到 `localhost:7002`（Desktop App 离线时缓冲，最多 1000 行/Service）
- 进程退出时推送 SSE state 事件（crashed / stopped）

### 阶段 2 — Desktop App 骨架
- Tauri 项目初始化（Rust + SolidJS）
- Rust backend：axum HTTP 服务器监听 7002，接收 SSE 连接
- 复制 Yurlog `buffer/`（`LogBuffer`、`ScrollableBuffer`、`CachedViewRenderer`）
- SolidJS frontend：渲染 Log Stream，默认 Tab + 每个 Service 自动创建 Pane

### 阶段 3 — Log Channel 端到端
- CLI Tool 连接 Desktop App 7002
- 接通：`omnidev_run` → 子进程输出 → SSE → Desktop App → Pane 显示
- 验证：Desktop App 离线时缓冲，上线后 flush

### 阶段 4 — Service State + Crash 检测
- CLI Tool 监听子进程退出码，区分正常退出（stopped）和异常退出（crashed）
- Desktop App 接收 state 事件，Pane 显示 crashed 状态标识
- State History：记录 Service 生命周期事件（启动时间、crash 次数）

### 阶段 5 — 剩余 MCP 工具
- `omnidev_stop`：发送 SIGTERM，推送 state: stopped
- `omnidev_restart`：stop + run，复用已有逻辑
- `omnidev_create_tab`：Desktop App 创建命名 Tab
- `omnidev_split_pane`：Tab 内分割 Pane
- `omnidev_bind_pane`：将 Pane 绑定到指定 Service

### 阶段 6 — Control Channel
- CLI Tool 监听 7001，`POST /services/{id}/stop` 和 `POST /services/{id}/restart`
- Desktop App UI：每个 Pane 显示 stop/restart 按钮，点击发送请求到 7001
