"""Optional signed macOS bundle test. Requires Python websockets 15. No real tool or device is used."""
from pathlib import Path
import json
import os
import subprocess
import tempfile
import time
from websockets.sync.client import connect

app = Path(__file__).resolve().parents[1] / "src-tauri/target/debug/bundle/macos/AhaKey Studio.app/Contents"
studio = app / "MacOS/ahakey-studio"
runtime = app / "Resources/bin/ahakey-runtime-rust"
hook = runtime.with_name("ahakey-hook")


def check(discovery, env):
    serial = 0
    private = "fake-prompt-for-isolation-test"
    data = json.loads(discovery.read_text())
    assert data["endpoint"].startswith("ws://127.0.0.1:")
    with connect(data["endpoint"], proxy=None, open_timeout=4) as socket:
        def rpc(method, **params):
            nonlocal serial
            serial += 1
            socket.send(json.dumps(dict(jsonrpc="2.0", id=str(serial), method=method, params=params)))
            reply = json.loads(socket.recv(timeout=5))
            assert reply["id"] == str(serial) and "result" in reply, (method,reply.get("error"))
            return reply["result"]

        rpc("runtime.hello", protocol={"major":1,"minor":0}, token=data["token"],
            client={"name":"Studio fixture","kind":"test","version":"1"})
        for _ in range(60):
            try:
                rpc("hooks.configure",enabled=True,allowAutomatic=False,deviceId="mock-x1")
                break
            except AssertionError:
                time.sleep(0.05)
        else:
            raise AssertionError("Mock device did not become ready")
        # Exercise the signed Swift parser and the nested Rust command-line adapter together.
        inputs = [
            ("CopilotUserPromptSubmit",dict(hook_event_name="UserPromptSubmit",session_id="fixture-1",prompt=private),"copilot","working"),
            ("OpenClawStatus",dict(status="waiting", session_id="fixture-2",prompt=private),"openClaw","waiting"),
        ]
        for argument, body, expected, status in inputs:
            result = subprocess.run([studio,"hook",argument],input=json.dumps(body),text=True,
                                    capture_output=True,env=env,timeout=10,check=True)
            assert result.stdout==""
            view=rpc("hooks.get")
            assert private not in json.dumps(view) and not view["approvals"]
            session=view["sessions"][0]
            assert session["tool"]==expected and session["status"]==status,session
        print("PASS: packaged Copilot and OpenClaw adapters send status only")
        processes={}
        try:
            for name in ("alpha","beta"):
                p=subprocess.Popen([hook,"--tool","codex","--event","PermissionRequest"],
                                   text=True,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                   env=dict(env,T3CODE_HOST_ID="simulated"))
                processes[name]=p
                p.stdin.write(json.dumps(dict(session_id=name,tool_name="Read",tool_input={"label":name})))
                p.stdin.close()
            for _ in range(100):
                view=rpc("hooks.get")
                pending={a["context"]["sessionId"]:a["requestId"] for a in view["approvals"] if a["decision"]=="pending"}
                if set(pending)==set(processes):
                    break
                time.sleep(0.04)
            assert set(pending)==set(processes)
            assert all(s.get("host")=="t3Code" for s in view["sessions"] if s["tool"]=="codex")
            for name,decision in [("beta","deny"),("alpha","allow")]:
                rpc("hooks.decide",requestId=pending[name],decision=decision)
                p=processes[name]
                assert p.wait(timeout=8)==0
                assert json.loads(p.stdout.read())["hookSpecificOutput"]["decision"]["behavior"]==decision
            print("PASS: two concurrent simulated Codex decisions delivered to their original hook processes")
        finally:
            for p in processes.values():
                if p.poll() is None:
                    p.terminate()
                    p.wait(timeout=5)


with tempfile.TemporaryDirectory(prefix="studio-hook-smoke-") as directory:
    discovery=Path(directory)/"discovery.json"
    env=dict(os.environ,AHAKEY_RUNTIME_DISCOVERY=str(discovery),CFFIXED_USER_HOME=directory)
    with subprocess.Popen([runtime,"--mock","--parent-stdin","--discovery",discovery],
                          stdin=subprocess.PIPE,env=env,stdout=subprocess.DEVNULL) as backend:
        try:
            for _ in range(120):
                if discovery.is_file():
                    break
                time.sleep(0.05)
            check(discovery,env)
        finally:
            backend.stdin.close()
            backend.wait(timeout=15)
