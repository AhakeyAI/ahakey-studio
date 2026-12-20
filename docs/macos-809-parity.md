# AhaKey Studio 与原生 macOS Build 809 的功能对照

对照本机 AhaKey Studio 0.2.4（809）和 [desktop PR #205](https://github.com/AhakeyAI/desktop/pull/205) 的 [d19cee1](https://github.com/AhakeyAI/desktop/tree/d19cee1634fafbdd583488c9789e708032161d65/ahakeyconfig-mac)。本次 Tauri 版本为 0.2.0。蓝牙、按键监听、语音和工具审批通过 Rust Runtime。灵动岛、USB 升级窗口和工具适配器由随包原生代码提供。

## 使用入口与验证范围

| 功能 | 操作 | 当前验证 |
| --- | --- | --- |
| 设备 | 设备信息中扫描、选择、连接、查看信号和固件，修改广播名称。更多菜单可单独重连键盘 | 模拟连接、过期连接拒绝、设置读写。改名收到应答后需重新扫描核对 |
| 模式和按键 | 切换四个编辑模式，点击实体键图示录入组合键、选择宏或 Voice 方案。在 Mode 区域切换实际工作模式，读取和保存自动待机时间 | 界面测试与隔离通信测试。选择编辑模式本身不会切换硬件 |
| 语音 | 更多 → 语音输入 → 四模式 Voice 接管。先查看四个原绑定，再选择 HID 和处理方式，明确确认才改 F18 | 覆盖接管、丢失回执、重开窗口按原任务查询、只读复核。硬件和本机输入就绪分别显示 |
| AI 审批 | 更多 → AI 联动与审批。关联 HID，逐个录入批准键和拒绝键，检查实际 HID 编号。可选择单次请求、批准、拒绝、交还工具 | 签名包用两个同时等待的合成 Codex 请求做反序决定，分别收到正确结果。未改变真实工具的授权设置 |
| 状态联动 | 设备信息 → 状态钩子。最近会话、灵动岛和键盘灯效使用工具事件。可同时显示四个会话 | Copilot 和 OpenClaw 随包适配器已通过模拟输入检测，合成提示词没有出现在 Runtime 视图。键盘实际发光需真机确认 |
| 多任务屏幕 | AI 联动与审批 → 键盘任务显示 → 切换到多任务。最多显示四个会话，等待中的任务优先，重连后需重新选择 | 已测切换确认、固定槽位、优先级、未知协议拒绝和命令编码。可选跟随前台终端高亮，仅对唯一匹配生效 |
| 前台任务高亮 | AI 联动与审批 → 跟随前台终端高亮任务，默认关闭。支持终端和 iTerm2。切换到目标终端后回到 Studio 请求权限 | 只用本机终端设备、进程组和启动时间关联。已测失效、进程复用与多义匹配清除，不改变审批对象 |
| 灯条与亮度 | 按编辑模式读取九个工作状态。选择 17 种效果之一，临时预览或只保存当前状态。关闭灯效可直接保存 | 状态映射、冲突拒绝与单项读回已测。预览由后台在五秒后结束，亮度仍为整机设置 |
| LCD | 选择图片或 GIF，裁剪、预览转换后的 RGB565 帧、逐帧查看、清空本地素材，按单模式或多任务写入 | 19 个位置、分帧、CRC、暂停恢复和局部草稿测试。清空本地素材保留设备内容 |
| 后台 | 菜单栏可进入设备、语音、审批、任务和权限页。更多菜单可清空剪贴板、隐藏到后台及打开更新检查 | 签名包在独立目录拉起模拟后台，退出前台后后台继续运行，显式停止后清理服务发现文件 |
| 应用更新 | 更多 → 关于 AhaKey Studio → 检查更新。可开启启动时自动检查 | 检查 Studio GitHub 正式版及本机架构的 DMG。在应用内下载，按大小与 GitHub SHA-256 校验，手动打开或在访达中显示。已覆盖摘要不匹配、避免覆写及打开前复核，未执行线上下载和升级 |
| 恢复出厂设置 | 读取恢复记录，确认供电和备份后再次确认。完成后执行只读核对 | 模拟了重复恢复、失去应答和拒绝旧尝试号。未在实物上执行恢复 |
| 固件 | 更多 → 固件升级 → 打开升级工具。可选择内置 X1 1.4.6 或本地 HEX，核对 HW1 / HW2，默认保留配置 | 校验了固件和两种架构的 wchisp 来源摘要、可执行权限及签名。未执行 USB 擦写或验证重连后的新版本 |

## AI 工具范围

- Claude Code、Codex 支持单次权限请求。Cursor 支持 Shell 和 MCP 请求。收到多个待批请求时需先指定实体键处理哪一条。
- Kimi Code、WorkBuddy、GitHub Copilot CLI、Antigravity、OpenCode、Cline、Pi、OpenClaw 和 DeepSeek Harness 同步状态，审批由工具处理。安装和移除通过各工具的接入页显式操作。
- Orca、T3 Code 和 LobeHub 由底层工具的 Hook 识别宿主。宿主只影响显示，审批始终属于发起请求的工具。

## 仍需完成或实测

1. 原生版资料迁移尚未覆盖旧 UserDefaults 草稿、语音偏好和已有 Hook 路径。当前实现保留 Tauri 自身草稿及 Runtime 回执，不读取旧 Agent 数据。
2. 固件升级目前使用内置与本地文件。在线签名固件目录、硬件自动选包和刷写后自动核对版本尚未接入。切勿把内置版本号当作该键盘的最新推荐版本。
3. 单任务事件与四槽多任务显示已接入。多任务模式需当前连接的协议标识、亮度和 19 个资源位置均通过核对。尚需实测物理屏幕显示、前台任务高亮、固件断电保持和不同硬件修订的差异。
4. 真实 AhaType 账户、付款、真人录音回填、工具安装后的真实会话及实体键审批仍需本次构建验收。当前未执行真实付款、安装第三方 Hook 或写入用户键盘。
5. 本地构建取相邻 Runtime。Studio 0.2.0 发布包固定使用 [Runtime v0.2.0](https://github.com/AhakeyAI/ahakey-runtime-rust/commit/4edde7d79681d0ecc13eae4294f031305abb94f6)。独立旧 Runtime 在运行时，Studio 只显示其声明支持的能力。

## 可重复验证

- 日常快测用 `npm run test:quick`，需要界面截图时运行 `STUDIO_SCREENSHOTS=1 npm run test:ui`。

- Runtime 目录运行 `cargo test --locked` 及 `cargo build --locked --bins`。
- Studio 目录运行 `npm run check`、`npm test`、`npm run test:ui`、`npm run test:signing`、`npm run test:runtime`，再运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml`。
- 本机调试包使用 `npm run tauri -- build --debug --bundles app`。运行 `npm run test:bundle` 核对签名与服务生命周期。可选的 `python3 scripts/smoke-hooks.py` 使用 Python websockets 15 与隔离模拟 Runtime，只处理脚本内的测试请求。
