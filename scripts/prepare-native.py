"""Stage the matching Runtime and Hook for the target selected by Tauri."""
import os
from pathlib import Path
import shutil
import sys


def target_platform():
    triple = os.environ.get('TAURI_ENV_TARGET_TRIPLE', '')
    if 'windows' in triple:
        return 'windows'
    if 'apple-darwin' in triple:
        return 'macos'
    platform = os.environ.get('TAURI_ENV_PLATFORM') or sys.platform
    return {'darwin': 'macos', 'win32': 'windows'}.get(platform, platform)


def main():
    root = Path(__file__).resolve().parents[1]
    target = target_platform()
    release = '--release' in sys.argv or (
        bool(os.environ.get('TAURI_ENV_PLATFORM')) and os.environ.get('TAURI_ENV_DEBUG') != 'true'
    )
    profile = 'release' if release else 'debug'
    suffix = '.exe' if target == 'windows' else ''
    runtime_name = 'ahakey-runtime-rust' + suffix
    hook_name = 'ahakey-hook' + suffix
    default = root.parent / 'ahakey-runtime-rust' / 'target' / profile / runtime_name
    runtime = Path(os.environ.get('AHAKEY_RUNTIME_BINARY', default)).resolve()
    hook = runtime.with_name(hook_name)
    if not runtime.is_file() or not hook.is_file():
        raise SystemExit(f'Build {runtime_name} and {hook_name} ({profile}) with cargo build --bins or set AHAKEY_RUNTIME_BINARY.')
    inputs = [(runtime, runtime_name), (hook, hook_name)]

    # Isolate staged resources when switching targets in the same checkout.
    resources = root / 'src-tauri/resources' / ('windows' if target == 'windows' else 'bin')
    resources.mkdir(parents=True, exist_ok=True)
    target_dir = Path(os.environ.get('CARGO_TARGET_DIR', root / 'src-tauri/target'))
    if not target_dir.is_absolute():
        target_dir = root / target_dir
    if target == 'macos':
        import native_macos
        identity, speech = native_macos.prepare(root, target_dir, profile, runtime, inputs)

    for destination in (resources, target_dir / profile / 'bin'):
        destination.mkdir(parents=True, exist_ok=True)
        for source, name in inputs:
            output = destination / name
            temporary = destination / (name + '.next')
            shutil.copy2(source, temporary)
            if target != 'windows':
                temporary.chmod(0o755)
            temporary.replace(output)
        if target == 'macos':
            native_macos.stage(root, destination, inputs, identity, speech, release)
    print(f'Staged {target} components ({profile}).')


if __name__ == '__main__':
    main()
