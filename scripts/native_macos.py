"""Build and stage only macOS helpers. The caller owns Runtime and Hook staging."""
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
from native_signing import sign_component, signing_identity


def prepare(root, target_dir, profile, runtime, inputs):
    identity = signing_identity(root)
    triple = os.environ.get('TAURI_ENV_TARGET_TRIPLE', '')
    architecture = ('x86_64' if triple.startswith('x86_64') else 'arm64' if triple.startswith('aarch64') else platform.machine())
    helper_override = os.environ.get('AHAKEY_INPUT_MONITOR_BINARY')
    if helper_override:
        helper = Path(helper_override).resolve()
    elif os.environ.get('AHAKEY_RUNTIME_BINARY'):
        # A supplied Runtime must use its accompanying helper, not an unrelated source checkout.
        helper = runtime.with_name('ahakey-input-monitor')
    else:
        source = root.parent / 'ahakey-runtime-rust/native/macos/InputMonitor.swift'
        if not source.is_file():
            raise SystemExit('Missing matching InputMonitor.swift; set AHAKEY_INPUT_MONITOR_BINARY for a prebuilt helper.')
        if triple.startswith('universal'):
            raise SystemExit('Provide a universal helper with AHAKEY_INPUT_MONITOR_BINARY for universal builds.')
        helper = target_dir / 'native' / profile / 'ahakey-input-monitor'
        helper.parent.mkdir(parents=True, exist_ok=True)
        temporary = helper.with_suffix('.next')
        subprocess.run(['xcrun', 'swiftc', '-O', '-swift-version', '5', '-target', f'{architecture}-apple-macosx13.0', '-parse-as-library', str(source), str(source.with_name('HIDFunctionKeyBridge.swift')), '-o', str(temporary)], check=True)
        temporary.replace(helper)
    if not helper.is_file():
        raise SystemExit('Missing matching ahakey-input-monitor; set AHAKEY_INPUT_MONITOR_BINARY or place it beside the supplied Runtime.')
    inputs.append((helper, 'ahakey-input-monitor'))

    speech_bundle = runtime.with_name('AhaKey Speech.app')
    if not os.environ.get('AHAKEY_RUNTIME_BINARY'):
        builder = root.parent / 'ahakey-runtime-rust/scripts/build-speech-helper.py'
        subprocess.run([sys.executable, str(builder), '--output', str(speech_bundle), '--architecture', architecture,
                        '--identity', identity, *(['--no-timestamp'] if profile == 'debug' else [])], check=True)
    if not (speech_bundle / 'Contents/MacOS/ahakey-speech').is_file():
        raise SystemExit('Missing matching AhaKey Speech.app beside Runtime; build the speech helper first.')

    command = ['cargo', 'build', '--manifest-path', 'src-tauri/Cargo.toml', '--bin', 'ahakey-runtime-supervisor', '--locked']
    if profile == 'release':
        command.append('--release')
    subprocess.run(command, cwd=root, check=True)
    supervisor = target_dir / profile / 'ahakey-runtime-supervisor'
    inputs.append((supervisor, 'ahakey-runtime-supervisor'))

    # Refuse mixed architectures: a successful bundle must be runnable on every included Runtime architecture.
    architectures = lambda path: set(subprocess.check_output(['/usr/bin/lipo', '-archs', str(path)], text=True).split())
    required = architectures(runtime)
    if not required.issubset(architectures(speech_bundle / 'Contents/MacOS/ahakey-speech')):
        raise SystemExit('Speech helper architecture does not match Runtime.')
    for binary, name in inputs:
        if not required.issubset(architectures(binary)):
            raise SystemExit(f'{name} does not support Runtime architectures: {sorted(required)}')
    return identity, speech_bundle


def stage(root, destination, inputs, identity, speech_bundle, release):
    staged_speech = destination / 'AhaKey Speech.app'
    if staged_speech.exists():
        shutil.rmtree(staged_speech)
    shutil.copytree(speech_bundle, staged_speech)

    for _, name in inputs:
        sign_component(destination / name, identity, release)

    source_dir = root / 'src-tauri/macos/FirmwareFlasher'
    for line in (source_dir / 'SOURCE_SHA256SUMS').read_text().splitlines():
        digest, name = line.split()
        if hashlib.sha256((source_dir / name).read_bytes()).hexdigest() != digest:
            raise SystemExit(f'Firmware resource integrity error: {name}')
    staged = destination / 'FirmwareFlasher'
    shutil.copytree(source_dir, staged, dirs_exist_ok=True)
    for arch in ('arm64', 'x86_64'):
        tool = staged / 'tools' / arch / 'wchisp'
        tool.chmod(0o755)
        sign_component(tool, identity, release)
