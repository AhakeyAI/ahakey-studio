"""Publish both verified macOS installers together from an existing version tag."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile


def release_assets(directory, tag):
    assets = [directory / f'AhaKey-Studio-{tag}-macos-{arch}.dmg' for arch in ['aarch64', 'x86_64']]
    for path in assets:
        if not path.is_file() or path.stat().st_size == 0:
            raise ValueError(f'Missing installer: {path.name}')
    return assets


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    root = args.root.resolve()
    version = json.loads((root / 'package.json').read_text())['version']
    if args.tag != 'v' + version:
        raise ValueError('Release tag must match package version')
    tag_commit = subprocess.check_output(['git', 'rev-parse', args.tag + '^{commit}'], cwd=root, text=True).strip()
    if tag_commit != subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip():
        raise ValueError('Release source must match checked-out tag')
    assets = release_assets(root / 'dist/release', args.tag)
    runtime = json.loads((root / 'runtime-source.json').read_text())
    notes = f'''AhaKey Studio {args.tag}，支持 macOS 13 及以上。

- 在键盘画布上编辑四个模式的按键、拨杆和灯效，批量更新 LCD 图片和动画。
- 先核对四个模式的 Voice 绑定，确认后可设置为按住说话、松开转写。支持 AhaType 云端文字整理。
- 在 Studio 中处理 Codex、Claude Code 与 Cursor 的单次审批，查看多任务状态和灵动岛提示。
- 在「关于 AhaKey Studio」检查更新，下载并校验适合本机的安装包。

Apple Silicon 请选择以 `aarch64.dmg` 结尾的文件，Intel Mac 请选择 `x86_64.dmg`。打开安装包后将应用拖入「应用程序」。安装包已包含 Runtime、语音与输入组件。

固件升级和恢复出厂设置会写入键盘，操作前请备份配置并确认设备型号和供电。[本版验证范围与已知限制](https://github.com/AhakeyAI/ahakey-studio/blob/{args.tag}/docs/macos-809-parity.md)

本版包含 [Runtime {runtime['revision'][:7]}](https://github.com/{runtime['repository']}/commit/{runtime['revision']})。
'''
    with tempfile.TemporaryDirectory(prefix='ahakey-release-') as temporary:
        body = Path(temporary) / 'notes.md'
        body.write_text(notes)
        # Keep the release hidden until all uploads have completed. Never replace existing releases.
        command = ['gh', 'release', 'create', args.tag, *map(str, assets), '--verify-tag', '--draft',
                   '--title', 'AhaKey Studio ' + args.tag, '--notes-file', str(body), '--generate-notes']
        prerelease = '-' in version.split('+')[0]
        if prerelease:
            command += ['--prerelease']
        subprocess.run(command, check=True)
        subprocess.run(['gh', 'release', 'edit', args.tag, '--draft=false',
                        '--latest=false' if prerelease else '--latest'], check=True)
