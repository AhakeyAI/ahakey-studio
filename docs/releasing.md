# Studio 构建与发布

首版交付 macOS 13+ 的 Apple Silicon、Intel 安装包，包含 Runtime、Hook、输入监听、语音组件和 supervisor。Studio 不依赖单独安装的 Runtime。

## CI

推送 `main` 或提交 Pull Request 时运行 [Studio CI](../.github/workflows/ci.yml)：

- 核对 npm、Cargo、Tauri 版本和固定的 Runtime 提交。
- TypeScript 构建、前端单元测试、带 `@smoke` 的 Playwright 界面测试和 Python 发布脚本测试。
- 两种 macOS 架构的 Rust 测试及模拟 Runtime 通信测试。

同一分支或 PR 出现新提交时，GitHub 会取消尚未完成的旧 CI。需要全量验证时，在 Actions 里手动运行 Studio CI。它会运行完整界面回归和双架构原生检查，不会打包或发布。

Runtime 的仓库和完整提交 SHA 保存在 [runtime-source.json](../runtime-source.json)。更新 Runtime 时显式修改此文件；构建不跟随 Runtime 的 main。

## CD

[Studio Release](../.github/workflows/release.yml) 在推送 `v*` 标签时执行。每次都针对指定提交执行完整界面回归。仅当同一完整提交 SHA 在 main 上已通过 CI，才复用两种架构的原生检查，否则两者都会重新执行。两种架构的打包与必要的 CI 并行进行，签名、公证后挂载 DMG 验证所有组件、架构、签名团队、公证票据和 Gatekeeper。发布仍须等待 CI 与打包全部通过，再上传草稿 Release 并公开。

Rust 缓存按 CI 和打包用途、CPU 架构、工具链与依赖锁文件区分，覆盖 Studio 和固定版本的 Runtime。日常 CI 关闭 Rust 调试符号，保留调试断言。只有推送到 `main` 的 CI 和在 `main` 上手动发起的预览打包会写入各自的缓存。PR 和正式标签只读缓存，首次构建或依赖变更时仍需编译。

手动运行工作流时：`release_tag` 留空且选择分支只构建预览包；选择版本标签或填写 `release_tag` 则发布该标签。重新打包时使用所选工作流版本的验证与发布脚本，应用与 Runtime 仍从原标签指定的提交构建，不移动标签或覆盖已有 Release。

验证时先用 `ditto` 将应用从只读 DMG 复制到可写目录，保留扩展属性和公证票据，模拟实际安装。Apple 票据服务的临时响应错误最多重试三次，签名无效、票据无效或撤销均阻止发布。若失败时已有 DMG，将在 Actions 保留三天诊断产物，不作为正式 Release 下载。

仓库 Actions Secrets：

| 名称 | 内容 |
| --- | --- |
| `MACOS_CERTIFICATE_P12_BASE64` | Developer ID Application 证书及私钥的 `.p12` 文件，Base64 编码 |
| `MACOS_CERTIFICATE_PASSWORD` | `.p12` 导出密码 |
| `APPLE_ID` | 公证账号 |
| `APPLE_APP_SPECIFIC_PASSWORD` | Apple App 专用密码 |
| `APPLE_TEAM_ID` | Developer Team ID |

签名身份从导入证书中选择，必须属于上述 Team ID。构建期间使用临时钥匙串，结束时清理。密钥仅进入发布 job，PR 测试不接触发布密钥。

## 发布新版本

1. 同步修改 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 和 `src-tauri/tauri.conf.json` 的应用版本。
2. 如需更新后台，修改 `runtime-source.json` 的固定 SHA。
3. 将改动提交并推送到 `main`，确认 CI 通过。
4. 在该提交创建并推送标签，例如：

   ```sh
   git tag -a v0.1.0 -m "AhaKey Studio v0.1.0"
   git push origin v0.1.0
   ```

标签必须与应用版本完全一致，且属于 `main` 历史。带 `-rc.1` 等后缀的版本标记为预发布，不占用 latest。

安装包名称为 `AhaKey-Studio-v版本-macos-aarch64.dmg` 和 `AhaKey-Studio-v版本-macos-x86_64.dmg`。打开 DMG 后将应用拖到“应用程序”。当前版本尚未接入应用内自动更新。

首次使用仍需在真机上授予蓝牙、麦克风、语音识别和相关输入权限。CI 使用模拟设备，不执行真实键盘写入。
