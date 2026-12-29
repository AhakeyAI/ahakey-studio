"""Run the native Studio client against a fresh, isolated Runtime simulator."""

from contextlib import contextmanager
import os
from pathlib import Path
import subprocess
import tempfile
import time
import struct
import zlib

root = Path(__file__).resolve().parents[1]
runtime = Path(
    os.environ.get(
        "AHAKEY_RUNTIME_BINARY",
        root.parent / "ahakey-runtime-rust/target/debug/ahakey-runtime-rust",
    )
)
if not runtime.is_file():
    raise SystemExit(
        "Build the sibling ahakey-runtime-rust repository, or set AHAKEY_RUNTIME_BINARY."
    )


@contextmanager
def mock_runtime(discovery):
    with tempfile.TemporaryFile(mode="w+") as log:
        process = subprocess.Popen(
            [str(runtime), "--mock", "--parent-stdin", "--discovery", str(discovery)],
            stdin=subprocess.PIPE,
            stdout=log,
            stderr=log,
        )
        try:
            deadline = time.monotonic() + 15
            while not discovery.exists():
                if process.poll() is not None or time.monotonic() > deadline:
                    log.seek(0)
                    raise RuntimeError("Mock Runtime did not start: " + log.read())
                time.sleep(0.05)
            yield
        finally:
            process.stdin.close()
            try:
                process.wait(timeout=35)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=5)
        if process.returncode:
            log.seek(0)
            raise RuntimeError("Mock Runtime did not stop cleanly: " + log.read())


subprocess.run(
    [
        "cargo",
        "build",
        "--manifest-path",
        "src-tauri/Cargo.toml",
        "--example",
        "runtime_session_smoke",
        "--locked",
    ],
    cwd=root,
    check=True,
)
with tempfile.TemporaryDirectory(prefix="ahakey-studio-smoke-") as temporary:
    discovery = Path(temporary) / "discovery.json"

    # Deterministic 160x80 RGB test pattern, created without image-library dependencies.
    def chunk(kind, data):
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data))
        )

    pixels = b"".join(
        b"\0" + bytes(value for x in range(160) for value in (x, y, (x + y) % 256))
        for y in range(80)
    )
    picture = Path(temporary) / "test.png"
    picture.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 160, 80, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(pixels))
        + chunk(b"IEND", b"")
    )
    # Keep one Studio session alive across two Runtime instances sharing a journal.
    restart = Path(temporary) / "restart"
    env = dict(
        os.environ,
        AHAKEY_RUNTIME_DISCOVERY=str(discovery),
        AHAKEY_SMOKE_IMAGE=str(picture),
        AHAKEY_SMOKE_RESTART=str(restart),
    )
    probe = root / "src-tauri/target/debug/examples/runtime_session_smoke"
    client = None
    try:
        with mock_runtime(discovery):
            client = subprocess.Popen([str(probe)], env=env, cwd=root)
            deadline = time.monotonic() + 45
            while not restart.exists():
                if client.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError("Studio did not reach the Runtime restart check")
                time.sleep(0.05)
        with mock_runtime(discovery):
            if client.wait(timeout=30):
                raise RuntimeError("Studio could not recover the original operations")
    finally:
        if client is not None and client.poll() is None:
            client.kill()
            client.wait()
