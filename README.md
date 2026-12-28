# AhaKey Studio

AhaKey Runtime 的桌面端，基于 Tauri 2、React 19 和 TypeScript。设备连接与事务执行由独立 Rust Runtime 持有；Studio 负责编辑、确认和任务呈现。

[macOS Build 809 功能对照、验收记录和已知差异](docs/macos-809-parity.md)

[代码目录、调用路径与扩展约定](docs/code-layout.md)

## 开发

需要 Node.js、Python 3 和平台的 Tauri 构建依赖。在相邻的 `ahakey-runtime-rust` 仓库运行 `cargo build --locked --bins`，然后在 Studio 目录运行下方命令。发布构建的 Runtime 也要使用 `--release`。使用预编译文件时可设置 `AHAKEY_RUNTIME_BINARY`，并在同一目录放置配套 Hook。

- macOS 需要 Xcode Command Line Tools。开发构建会准备输入监听、语音助手、后台管理进程和刷机工具。指定外部 Runtime 时还需提供同目录的 `AhaKey Speech.app` 和 `ahakey-input-monitor`，也可以通过 `AHAKEY_INPUT_MONITOR_BINARY` 单独指定输入组件。
- Windows 预览版只准备 `ahakey-runtime-rust.exe` 和 `ahakey-hook.exe`。请确保 `python3` 在 PATH 中可用。退出托盘时会关闭 Studio 启动的 Runtime，独立启动的 Runtime 不受影响。

```sh
npm ci
npm run tauri dev
```

`npm run dev` 提供前端浏览器预览。实际 Runtime IPC 在 Tauri Rust 宿主中执行，认证 token 不进入 WebView。

## 平台实现

| 目录 | 职责 |
| --- | --- |
| `src/platform/` | 选择平台能力和更新面板。macOS 独有的灵动岛、权限设置、终端高亮和刷机入口放在 `macos/` |
| `src-tauri/src/platform/macos/` | launchd 与 supervisor、系统设置、原生状态 Hook、灵动岛、固件和更新 |
| `src-tauri/src/platform/windows/` | 托盘持有的 Runtime 子进程、Windows 设置、Hook 路径和无控制台启动 |
| `src-tauri/src/service.rs`、`runtime_client.rs`、`runtime_session.rs` | 共用服务状态、外部 Runtime 识别、认证、订阅和请求处理 |
| `src/features/`、`src/runtime/` | 共用界面、设备编辑、事务及 Runtime 协议 |

新增系统能力时先在目标平台实现，在 `src/platform/` 声明可用范围。公共页面按能力显示入口。原生文件单独暂存到 `resources/bin/` 和 `resources/windows/`，各自的 Tauri 配置将对应文件映射到包内 `bin/`。

Windows 预览版保留设备读写、灯效、屏幕、开发工具接入和屏幕审批。已接入 Voice 键和 Whisper 本地转写。实体审批键、固件升级与应用更新尚未开放。在 Windows 上设置 `AHAKEY_RUNTIME_BINARY` 后运行 `cargo test --manifest-path src-tauri/Cargo.toml --test windows_service -- --ignored` 可用模拟设备检查后台启停、复用及外部进程保护。

### Windows 本地语音

1. 使用带 Windows 语音模块的 Runtime。Studio 会在启动内置 Runtime 时开启 `--input-monitor`。独立运行时需要自行传入这个选项。
2. 打开“语音输入”。内置模型的安装包会自动加载模型。精简包可点击“下载并准备模型”，首次下载约 60 MB 的 [Whisper Base Q5 多语言模型](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base-q5_1.bin)。离线安装可将该文件放入 `%LOCALAPPDATA%\AhaKey\runtime\models\` 后刷新状态。Runtime 会校验文件。
3. 在 Windows 设置中允许桌面应用访问麦克风。选择识别语言并保存后，可用“开始试录”和“结束录音”检查默认麦克风，无需连接键盘。
4. 在当前模式选择 Voice 键，将“本地转写 · F18”写入键盘。在“语音输入”选择对应输入设备和关联键盘，选择“按住录音，松开结束”，启用 Voice 键并保存。需要在其他模式使用时也要配置该模式的 Voice 键。

单次录音最长 120 秒，结束后在本机识别并显示文字，可手动复制。只有在启用 AhaType 且该模式的本次手势配置了整理时才会上传转写文字。勾选“按键录音结束后输入到当前文本框”并保存后，实体 Voice 键会将最终文字输入录音开始时的编辑框。试录、密码框、输入位置变化或无法核对目标时均不自动粘贴。

## 当前实现

- 设备概览：实时显示连接、电量、模式与任务；通过 Runtime 连接或断开键盘。
- 原生会话：私有 discovery、loopback 地址校验、hello 认证、原子快照与持续事件订阅；支持请求关联、心跳、重连、实例切换和事件缺口恢复。
- 键位编辑：四个模式、四个物理键，快捷键、修饰键和宏。读取后直接显示设备键位；未写入的修改保留，未知键位保持未知。
- 独立改键：写入前重新获取 baseToken，确认指定键的动作差异，只提交改动键。写入期间继续编辑时，旧任务完成不会清除新草稿。
- 亮度与描述：独立修改全局亮度与四个模式的按键描述；先确认同步，未知项保持未知，历史草稿可恢复。提交时冻结明确修改的字段，旧任务完成不清除新编辑；任务和草稿随其他配置一起持久保存。
- OLED：PNG/JPEG/GIF 本地预览、原生 SHA-256 与逐块确认传输、19 个目标位置、帧数限制、上传确认、进度、暂停及继续。静态图片支持缩放、移动并确认裁剪为 160×80 PNG；最大 2 MiB。GIF 保留原帧数，须为 160×80、100ms/帧、无限循环。上传后显示进度弹窗，可暂停并核对键盘控制恢复，也可返回编辑让任务继续。
- 在 macOS「系统与权限」中点击「拖拽授权输入监控」或「拖拽授权辅助功能」，将浮窗图标拖入对应的系统列表并开启开关。列表已有条目时直接开启。点击浮窗中的文件名可在访达中定位 `ahakey-runtime-supervisor`，再通过系统设置的「＋」添加。授权由后台自动核对，断开连接时显示未知。独立 Runtime 请为其实际启动程序授权。
- 首次配置时打开「新手引导 → 语音与权限」，等待输入监控授权后点「启用并重启后台」。Studio 会检查语音、设备写入和待处理审批，重启后等待实际 HID 键盘出现。只有一台键盘和一个输入设备时会预选，确认四模式方案后才启用语音键。保留的「后台输入观察」开关只保存下次启动偏好。
- 语音自动粘贴使用后台组件的辅助功能权限。跟随前台终端高亮需要单独将 Studio 应用拖入辅助功能列表，并按需允许访问终端的自动化权限。
- 任务恢复：提交前持久保存原任务 ID、请求及素材引用；重连和重新打开后查询原任务。连接失败不会自动重发设备写入。
- 本地草稿和任务记录保存在桌面 WebView 的 localStorage。OLED 已准备素材保存在 Runtime 资源目录；重开 Studio 可继续使用素材引用，本地原图预览需重新选择文件。

macOS 已接入会话级后台管理：打开 Studio 时附着已有 Runtime，未运行时启动随包提供的 Runtime。退出 Studio 后 Runtime 继续运行；在“系统与权限”中主动停止后台时，先持久保存停止意图，再结束 Runtime，当前 Studio 不自动重启它。下次打开 Studio 可重新启动。

Studio 启动后常驻菜单栏。关闭主窗口会销毁 WebView 并释放页面内存；从菜单栏选择“打开 AhaKey Studio”或点击 Dock 图标会重新创建窗口，恢复持久化草稿和 Runtime 任务。正在裁剪/准备图片或有未保存的语音设置时，关闭会暂时隐藏窗口以保留编辑，完成后再次关闭即可释放。“退出 AhaKey Studio”或 Command-Q 退出 Studio，Runtime 继续运行。本功能不添加开机自启。

2026-10-31 本机测量：同一次 Studio 运行中，主进程与关联 WebKit 进程的 `phys_footprint` 合计从开窗约 104 MB 降到关窗约 59 MB，减少约 45 MB；WebContent 进程退出，GPU/Networking 缓存仍可能驻留。后台 Runtime、语音、输入监听 PID 不变。此数值不含独立后台，且随页面内容和系统缓存变化。

后台使用当前 GUI 会话的 launchd job 与独立 supervisor。Runtime 异常退出后以 1、2、4 秒退避，最多自动重启三次；预算用尽后需手动恢复。预算属于本次开机，重启后不会沿用旧故障预算。plist 放在应用数据目录的 `runtime-session` 中，不安装到 `~/Library/LaunchAgents`，电脑重启后不会因登录扫描而自启。

Studio 直接通过 discovery 和认证 WebSocket 对接 Rust Runtime。已运行的外部 Runtime 只附着，不按保存的 PID 关闭；未运行时启动随包 Runtime。启动检查以 Runtime 自身的所有权锁为准。已接入 Windows Whisper、macOS Apple Speech 与 Claude Code／Cursor／Codex／Kimi Code Hook。

“系统与权限”中可保存后台输入观察开关，默认关闭。设置在下一次后台启动时生效，保存开关不会重启 Runtime 或中断现有任务；可在同页关闭并重新启动后台来应用。Runtime 通过 `--input-monitor` 启动随包 helper，并管理其生命周期；模拟模式不会启动真实监听。独立启动的 Runtime 仍从原启动来源配置，Studio 不接管它。权限页直接使用 Runtime 的状态，兼容旧版缺少 `snapshot.input` 的情况；不读取 Studio 自身的授权来推断后台是否获准，也不保存按键内容。蓝牙授权尚无 Runtime 查询接口，界面提供系统设置入口，不推断授权结果。

### 设备状态的含义

键位页的“已知”来自 Runtime 当前配置/读回结果，不声称每次都重新读取了物理 Flash。OLED 当前资源区域显示设备元数据，预览区域显示本地文件。完成状态来自 Runtime 的任务确认；真机显示方向和断电保持另需硬件验收。

## 隔离联调

默认 macOS discovery：`~/Library/Application Support/AhaKey/runtime/discovery.json`。`AHAKEY_RUNTIME_DISCOVERY` 可指定测试路径。

先在 Runtime 仓库运行：

```sh
cargo run --locked -- --mock --discovery "$HOME/.ahakey-studio-dev/discovery.json"
```

随后在 Studio 仓库运行：

```sh
AHAKEY_RUNTIME_DISCOVERY="$HOME/.ahakey-studio-dev/discovery.json" npm run tauri dev
```

命令行只读检查：

```sh
AHAKEY_RUNTIME_DISCOVERY="$HOME/.ahakey-studio-dev/discovery.json" \
  cargo run --manifest-path src-tauri/Cargo.toml --example runtime_probe
```

自动真实 IPC 联调：

```sh
npm run test:runtime
```

脚本启动一个私有临时目录中的 `--mock` Runtime，验证单键修改、其他配置不变、事件完成、重连核对、亮度/描述字段补丁、PNG 素材准备、OLED 上传与 CRC 读回，然后关闭测试进程。默认使用相邻仓库 `../ahakey-runtime-rust/target/debug/ahakey-runtime-rust`；可设置 `AHAKEY_RUNTIME_BINARY`。不会连接真实键盘。

## 检查与构建

日常修改运行 `npm run test:quick`。它会运行前端单元测试和带 `@smoke` 的关键界面流程，覆盖首次启动、设备选择、配置写入、语音录入与接管、Codex 审批和后台重启。

完整界面回归用 `npm run test:ui`。布局检查始终执行，默认只在失败时保存截图。要导出界面对照图，用 `STUDIO_SCREENSHOTS=1 npm run test:ui`，图片写入 `test-results/`。Playwright 下次运行会清空该目录。

推送到 main 或提交 PR 时，Studio CI 在 Linux 上构建前端并运行快测。手动运行 Studio CI 或打包发布时会执行完整界面回归。两种架构的 macOS 任务运行 Tauri 测试和与指定版本 Runtime 的通信测试。Runtime 自身的全量测试在 Runtime 仓库执行。

```sh
npm run check
npm test
npm run test:ui
npm run test:service
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings
npm run tauri build -- --debug --bundles app
```

本机优先使用 Playwright 配套 Chromium，缺少时可使用“应用程序”中的 Google Chrome。也可运行 `npx playwright install chromium` 或设置 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定浏览器。界面测试使用测试专用 Tauri bridge fixture；原生测试与 `test:runtime` 分别覆盖 socket 故障和实际 Runtime 协议。

`npm run test:service` 在临时目录中注册唯一的 Mock launchd job，验证控制端退出后存活、单实例、崩溃恢复、主动停止、重新打开、输入观察偏好持久化与启动参数、恢复预算。`npm run test:bundle` 在构建开发包后启动真实 Studio 窗口，使用独立 Mock Runtime 验证随包组件与退出后后台存活；测试结束清理会话任务。它们不会连接真实键盘。

本地开发包位于 `src-tauri/target/debug/bundle/macos/AhaKey Studio.app`。签名身份通过 `APPLE_SIGNING_IDENTITY` 或本机 `signing-identity.local` 配置，详见下文；公开分发仍需公证。

原生通信层已接入新增的 `configuration.patch`，支持独立亮度和指定键描述，联调覆盖原任务恢复及其他键位、灯效、OLED 不变。“亮度与描述”编辑页通过该接口提交修改。此方法依赖相邻 Runtime 仓库本次增量；旧 Runtime 不支持时不可退回整组覆盖写入。契约见 [字段级接口](../ahakey-runtime-rust/docs/configuration-patch-api.md)。

## macOS 功能

- 从键盘画布进入快捷键录入、模式和待机、灯效预览、亮度及 LCD 画面编辑。
- 从更多菜单进入四模式 Voice 接管、AI 联动与审批、重新连接设备、恢复出厂设置和固件升级。在关于页面检查应用更新、下载并校验安装包，在访达中显示或打开 DMG。
- USB 升级窗口包含内置固件及本地 HEX 校验，默认保留配置。发布前仍需完成真机及断电恢复验收。

2026-10-23 范围更新：按用户决定，旧 macOS Agent 的兼容、迁移、接管与回退不在本项目范围内。Studio 只对接 Rust Runtime。

产品依据：[macOS Runtime 集成决策](https://github.com/AhakeyAI/desktop/blob/runtime/docs/macos-runtime-integration-decisions.md)。Runtime API：[接口参考](https://github.com/AhakeyAI/ahakey-runtime-rust/blob/main/docs/websocket-api.md)、[OLED 上传](https://github.com/AhakeyAI/ahakey-runtime-rust/blob/main/docs/oled-api.md)。

Apache-2.0，见 [LICENSE](LICENSE)。

### 显式设备读回

键位和亮度/描述页面新增“从设备完整读取”，调用配套 Runtime 的 `configuration.read`。这是异步设备任务；原有缓存刷新改名为“刷新已知键位/设置”。读取最多三次，界面显示当前尝试和失败原因，支持手动重试。读取期间写入禁用，本地编辑继续；键位读取完成后直接更新未修改的键，保留未写入草稿。亮度与描述仍通过同步设置导入。

读取进度通过 `configuration.get` 的 `read` 与配置事件恢复。刷新或退出 Studio 不取消 Runtime 的读取；Runtime 重启后重新建立基线。完整读回覆盖四模式键位/描述/灯效和亮度，无法表示的字段保持未知。配套 Runtime 必须包含 `configuration.read` 扩展，旧版本会禁用入口。MockX1 没有硬件读回，明确显示“不支持”；成功路径由真实 X1 读回协议捕获数据和 WebSocket 测试覆盖，仍待真机验收。

### 配置任务暂停与续写

任务记录中，支持字段事务的配置任务提供“暂停配置写入”和“核验并继续配置”。暂停完成当前字段（键位的清除/设置帧一起完成），继续使用原任务 ID，先读取设备并跳过已一致项目。新编辑的草稿不加入旧任务；外部修改冲突或字段不可读取时保留暂停并提示处理。

进度分别显示字段 ACK、读回核验和保存命令 ACK。Runtime 重启后保留暂停任务，不自动重发。没有读回能力的固件与 Mock 不伪造验证结果；首次写入可显示 ACK 完成，续写需可用的读回。真机断电保持及设备输入恢复仍需验证。协议细节见相邻 Runtime 的 `docs/configuration-transactions.md`。

### 原生 macOS 参考设计

2026-10-25 根据旧客户端 v0.2.0 (87) 的 57 张截图目录重做界面：顶部设备状态栏、四模式分段控件、可点击键盘画布、右侧配置面板与底部草稿状态栏。参考位于相邻 `AhakeyAI-desktop/design-reference/native-macos-2026-10-25/index.html`，截图仅用于设计对照，不随应用打包。

点击按键、灯条或 LCD 可进入已有的键位、亮度/描述与素材编辑；连接设备及硬件切换模式时，画布与配置面板自动跟随；点击标签可查看其他模式，未写入草稿按模式保留，查看操作不会修改键盘运行模式。设备信息、任务记录、权限诊断、帮助中心与新手引导使用弹窗展示。设备设置支持灯效映射和预览。macOS 的固件升级窗口可选择内置固件或本地 HEX 文件。

默认窗口 1180 × 712，最小 900 × 640。界面测试覆盖画布与编辑器模式一致性、仅确认后提交、断线草稿恢复、弹窗与键盘操作、最小窗口宽度。

### 语音输入与 AI 编程联动

在“设备信息”中管理状态钩子，在“AI 联动与审批”中录入实体按键、核对会话和处理单次请求。画布上的拨杆打开绑定编辑器。

先在相邻 Runtime 仓库运行 `cargo build --bins --locked`，再启动或打包 Studio。原生准备脚本会构建并包含 `AhaKey Speech.app` 和 `ahakey-hook`。

- macOS 语音输入：Apple Speech 实时转写、按住／点击 F18 录音、原生悬浮窗、复制与原输入框自动粘贴。先启用后台输入观察并重启 Runtime，再请求麦克风／语音识别权限，选择当前输入设备并保存。自动粘贴另需辅助功能授权。试录只预览，不自动粘贴。
- 开发工具接入：在新手引导中选择工具并安装用户级 Hook。Claude Code、Codex 支持审批请求，Cursor 支持 Shell 和 MCP 审批；Kimi Code 2.x 同步状态，审批仍在 Kimi 中处理。
- Runtime 重启或设备重连后，根据稳定 HID 身份恢复语音，根据原 BLE 设备及模式恢复手动 AI 联动；无稳定身份的旧输入组件仍需重新选择。自动批准、会话和待审批不恢复。退出 Studio 后 Runtime 继续处理已启用的功能。
- AhaType 云端账户、会员额度、微信充值与兑换已接入，短按/长按云端整理策略随 Voice 预设写入；已启用的工具联动可以向键盘发送工作状态灯光命令。原生真人录音、输入输出、真实工具会话与实体拨杆仍需验收；真实云账户、微信支付和兑换同样需要发布前验收，UI 测试使用模拟数据。

详细契约与验收清单见 [语音与 Hook](../ahakey-runtime-rust/docs/voice-and-hooks.md)。


## 开发工具接入

新手引导的“连接开发工具”步骤提供一个工具选择器，以及安装、修复、移除操作。配置按工具分开保存，只有安装后收到的对应工具事件才显示“已收到事件”。

| 工具 | 用户配置 | 联动范围 |
| --- | --- | --- |
| Codex | `$CODEX_HOME/hooks.json`，默认 `~/.codex/hooks.json` | 会话、工具调用、审批、完成 |
| Claude Code | `$CLAUDE_CONFIG_DIR/settings.json`，默认 `~/.claude/settings.json` | 会话、工具调用、审批、完成 |
| Cursor | `~/.cursor/hooks.json` | 会话、工具结果、Shell 和 MCP 审批、完成 |
| Kimi Code 2.x | `~/.kimi-code/config.toml` | 会话、工具调用、审批状态、完成、中断；不代替用户批准 |

安装前显示目标路径和范围。安装会备份原文件，保留原设置和其他 Hook；Kimi TOML 保留注释。组件保存在应用数据目录 `integrations/<tool>/ahakey-hook`，更新后通过“修复接入”同步组件。Codex 沿用已有接入目录和安装记录。

移除只删除安装记录中精确匹配的条目，用户改过的条目保留。接入安装不更改工具的权限模式或信任记录。Codex 和 Claude Code 可在 `/hooks` 检查定义；Cursor 在设置中检查 Hooks；安装后开始新会话。

参考旧版 `AhakeyAI-desktop/ahakeyconfig-mac/Sources/Utilities/AgentManager.swift` 的工具范围，协议按当前官方文档核对：[Claude Code](https://code.claude.com/docs/en/hooks)、[Cursor](https://cursor.com/docs/hooks)、[Kimi Code](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/hooks.html)。Kimi 的 `PermissionRequest` 是观察事件；Cursor 使用可返回 `ask` 的 Shell/MCP 事件，避免把 `preToolUse` 当成可交还人工审批的接口。

本地调试包支持 Developer ID 证书签名；公开分发仍需带时间戳的发布构建及公证。登录启动尚未实现，电脑重启后打开 Studio 会启动后台。


## macOS 本机签名与权限保持

`npm run tauri` 与原生组件准备脚本共用签名身份：优先读取 `APPLE_SIGNING_IDENTITY`，其次读取仓库根目录的 `signing-identity.local`（单行证书名称，已被 Git 忽略）。两者都未配置时使用临时签名；临时签名的哈希随重建变化，可能导致输入监控等已有授权不再匹配。

使用钥匙串内同一证书签名，并固定 Studio、Runtime、supervisor、input-monitor 和 Hook 的签名标识，避免用编译产物文件名或每次变化的哈希作为组件身份。Studio、Runtime 和 supervisor 作为语音进程的权限责任方也声明 `com.apple.security.device.audio-input`；只给 Speech 子进程声明会被 hardened runtime 拒绝。首次从临时签名切换到证书签名，需要在系统设置重新授权输入监控，并通过语音页面请求麦克风、语音识别权限。自动粘贴还需要辅助功能权限。

本地 `npm run tauri build -- --debug --bundles app` 在组装后签名并执行严格验证，不请求 Apple 时间戳服务；仅用于本机验证。发布构建保留时间戳流程，分发前另行公证。`npm run test:signing` 验证证书选择、组件标识和签名失败处理。

重建前先通过 Studio 停止后台并退出应用；重建后重新打开。覆盖运行中的 bundle 不会自动替换已启动的 Runtime 进程。权限恢复后检查输入状态为 listening、语音权限为 granted，再按住 Voice 说话并松开，确认录音、结束和转写完成事件。

2026-10-30 本机验收：补齐权限责任进程的麦克风 entitlement 后，保持同一证书重签并重启，输入监控与语音识别授权保留；用户允许麦克风后 Voice 绑定自动恢复。真机 F18 按下进入 recording，松开进入 finalizing，随后 completed、转写长度 4、无错误。自动粘贴未在此轮验收。


### 界面规范

所有页面使用系统字体，字号限定为 12、13、16、20px。普通状态用文字呈现，主要区域之间保留 0.5px 分界线，列表内部用留白；正文统一 1.5 倍行高，相关内容间距 8px、表单项 16px、功能分组 24px。仅弹窗保留一层阴影；不使用渐变、背景模糊、装饰眉标或中圆点分隔。下拉框保留原生键盘操作，隐藏箭头；审批方式使用单选项。维护操作和诊断标识按需展开。

`tests/ui/design.spec.ts` 与各功能页的视觉检查覆盖主界面、设备、权限、任务、帮助、语音、新手引导及上传/裁剪弹窗；检查字号、横向溢出，并生成截图供复核。

### 自动构建与发布

推送 `main` 和 Pull Request 自动运行 CI；推送与应用版本一致的 `v*` 标签，验证通过后发布双架构 macOS 安装包。签名、公证配置及操作见 [发布指南](docs/releasing.md)。
