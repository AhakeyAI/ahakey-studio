# Studio 代码目录

Studio 负责编辑、确认、操作记录和原生窗口。Runtime 拥有设备连接、硬件操作和语音会话。两端通过带版本协商的本地协议通信。

## 从一次改键开始

1. [App.tsx](../src/App.tsx) 组装主窗口。工作区的 [导航](../src/features/workspace/useNavigation.ts) 维护当前模式、编辑器和弹窗，[设备选择](../src/features/devices/useDeviceSelection.ts) 管理选中的键盘。
2. [按键模型](../src/features/keymap/model.ts) 生成带基线和操作 ID 的请求。工作区保留本地草稿，等待确认后才提交。
3. [前端客户端](../src/runtime/client.ts) 显式导出调用接口。[operations.ts](../src/runtime/client/operations.ts) 让同一台设备的新编辑等待正在取消的读取结束。连接变化时，过期请求不再发送。
4. [Tauri 命令](../src-tauri/src/commands/device.rs) 将请求交给 [RuntimeSession](../src-tauri/src/runtime_session.rs)。会话驱动负责连接、请求关联、超时和重连。写入失去响应时按原操作 ID 查询，避免重放。
5. [事件视图](../src-tauri/src/runtime_session/view.rs) 检查实例、订阅和事件序号。[工作区](../src/features/workspace/useWorkspace.ts) 对账任务，按键模型核对回执和草稿修订号，再更新同步状态。

## 连接和任务的归属

- [useEditorSession.ts](../src/features/workspace/useEditorSession.ts) 为改键、拨杆、设置和屏幕编辑器跟踪 Runtime 连接代次、设备 ID、键盘连接 ID 和就绪状态。键盘可以在 Runtime 仍在线时重连。旧连接上的预读不能授权新写入，草稿保留，重新确认后再提交。
- [reads.ts](../src/runtime/reads.ts) 区分排队、已发送和正在取消的读取。排队时离开页面只需本地撤销。已经送出的读取按设备和请求 ID 取消。同一台键盘的新操作等待取消完成，其他键盘可继续工作。
- [reply.rs](../src-tauri/src/runtime_client/reply.rs) 解析协议应答。[pending.rs](../src-tauri/src/runtime_session/pending.rs) 校验截止时间和操作 ID。尚未发送的写入可以明确报告未提交。已发送的写入遇到无效回执时，保留原任务 ID 供查询。
- [snapshot.rs](../src-tauri/src/runtime_client/snapshot.rs) 定义首次连接和增量事件共用的字段检查。已知主题的数据无效或已知任务被归给其他设备时，不覆盖现有状态，也不推进事件序号。

## 写入回执与恢复

[useWorkspace.ts](../src/features/workspace/useWorkspace.ts) 负责本地草稿和任务的持久化。[useTaskRecovery.ts](../src/features/workspace/useTaskRecovery.ts) 统一处理改键、拨杆、设置和 OLED 的提交、查询、暂停和继续。编辑器先保存草稿与原任务，再由工作区提交一次。明确拒绝会保留草稿，结果未知时只按原 ID 查询。断线、更新的订阅状态或新查询会使旧响应失效。

- [method.rs](../src-tauri/src/runtime_session/method.rs) 区分写入受理回执和完整任务记录。[pending.rs](../src-tauri/src/runtime_session/pending.rs) 对照当前快照校验任务身份。订阅事件、初始快照和查询结果必须指向同一台设备。
- [operations.ts](../src/features/workspace/operations.ts) 把完整回执交给对应编辑器，按字段证据和草稿修订号对账。[rows.ts](../src/features/tasks/rows.ts) 同时匹配设备与任务 ID，避免将其他键盘的状态或控制按钮放到本地记录上。

## 语音状态

[voiceState.ts](../src/runtime/voiceState.ts) 统一判定按键等待、麦克风启动、录音、转写、整理和输出状态。[presentation.ts](../src/features/voice/presentation.ts) 负责界面文案。上一句转写或整理时允许开始下一次录音，设置仍锁定。按键正在判定时，试录不能抢占按键。

## 修改入口

| 要做的改动 | 修改位置 | 要保持的约定 |
| --- | --- | --- |
| 新增编辑器 | `src/features/<功能>/`、[workspace/state.ts](../src/features/workspace/state.ts)、[workspace/operations.ts](../src/features/workspace/operations.ts) | 编辑器负责校验回执。工作区统一处理缺失任务、暂停、继续和未知结果。旧版 v1 草稿补齐新增字段。 |
| 新增 Runtime 调用 | `src/runtime/client/`、[会话命令](../src-tauri/src/runtime_session/commands.rs)、[方法策略](../src-tauri/src/runtime_session/method.rs) | 在客户端构造参数，在会话层指定读写语义、超时和允许的方法。界面通过公开入口调用。 |
| 新增 Tauri 命令 | [命令清单](../src-tauri/src/commands/catalog.rs)、[主窗口权限](../src-tauri/capabilities/default.json) | 清单驱动命令注册和权限生成。单独审查授权范围。构建检查主窗口显式授权与清单是否一致。 |
| 新增系统功能 | [前端平台入口](../src/platform/index.ts)、[Rust 平台入口](../src-tauri/src/platform/mod.rs) | 共享界面按能力选择入口，平台实现和系统权限调用留在相应目录。 |
| 修改服务或订阅生命周期 | [bridge.rs](../src-tauri/src/bridge.rs)、[lib.rs](../src-tauri/src/lib.rs) | 主窗口拥有一个观察任务。重新加载会替换旧任务，过期的清理请求不能移除新任务。 |

## 回归验证

在相邻的 Runtime 仓库运行 `cargo build --locked --bins`。按 [开发说明](../README.md#开发) 准备依赖后，在 Studio 运行以下命令。

```sh
npm run build
npm test
npm run test:ui
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run test:runtime
```

界面测试使用模拟的 Tauri 接口。`test:runtime` 通过实际 WebSocket 连接隔离的 Runtime 模拟设备。脚本保留同一个 Studio 客户端，重启模拟 Runtime，验证自动发现、新旧会话隔离，以及改键、屏幕和配置三类回执的一致性。实体键盘、麦克风、系统授权与跨应用粘贴需要单独验收。
