import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../components/Dialog";
import {
  deviceControl,
  describeError,
  normalizeError,
  type DeviceControl,
  type RestoreStatus,
} from "../../runtime/client";
import type { ClientView, Device } from "../../runtime/types";
import { modeNames } from "../workspace/KeyboardCanvas";
import { effects, states, LightSummary } from "./LightSummary";

type Scope = { runtime: ClientView; device: Device };
export function hasControls({ device, runtime }: Scope) {
  return (
    runtime.status === "connected" &&
    runtime.inspection?.methods.includes("device.control") &&
    device?.connectionState === "ready" &&
    !!device.information?.connectionId
  );
}
function useControls(scope: Scope) {
  const { runtime, device } = scope;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const connection = device.information?.connectionId;
  const run = async (command: DeviceControl, success = "") => {
    if (!connection || !hasControls(scope) || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await deviceControl(
        runtime.generation,
        device.deviceId,
        connection,
        command,
      );
      if (mounted.current) {
        setMessage(success);
        return response;
      }
    } catch (e) {
      const code = normalizeError(e).code;
      if (mounted.current)
        setMessage(
          (
            {
              RESTORE_UNCONFIRMED:
                "未收到完整恢复结果。请重新连接并读取状态，不要重复恢复。",
              RESTORE_REFUSED: "键盘拒绝了恢复请求，请检查固件支持。",
              SETTING_CONFLICT:
                "键盘上的设置已变化，请重新读取并核对后再写入。",
              SETTING_UNCONFIRMED: "设备读回值不一致，请重新读取。",
              CONNECTION_CHANGED: "连接已变化，请重新读取。",
              UNSUPPORTED_CAPABILITY: "当前固件未提供这项设置。",
              DEVICE_TIMEOUT: "未收到完整应答，请重连后核对。",
              BUSY: "键盘忙，请等待当前任务完成。",
            } as Record<string, string>
          )[code] ?? describeError(e),
        );
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return { run, busy, message };
}
function Confirm({
  title,
  detail,
  close,
  submit,
}: {
  title: string;
  detail: string;
  close: () => void;
  submit: () => void;
}) {
  return (
    <Dialog
      title={title}
      initialFocus="action"
      onClose={close}
      actions={
        <>
          <button className="secondary-button" onClick={close}>
            取消
          </button>
          <button
            className="primary-button"
            onClick={() => {
              close();
              submit();
            }}
          >
            确认写入
          </button>
        </>
      }
    >
      <p>{detail}</p>
    </Dialog>
  );
}
export function ModeControls({ mode, ...scope }: Scope & { mode: number }) {
  const { device } = scope;
  const { run, busy, message } = useControls(scope);
  const [minutes, setMinutes] = useState<number>();
  const [draft, setDraft] = useState(30);
  const [confirm, ask] = useState<"mode" | "standby">();
  const actual = device.workMode;
  const title = (v: number) => (v ? v + " 分钟" : "不自动待机");
  const [baseline, setBaseline] = useState(0);
  async function read() {
    const result = await run({ action: "readStandby" });
    setMinutes(result?.minutes);
    if (result?.minutes != null) setDraft(result.minutes);
  }
  async function submit() {
    if (confirm === "mode") {
      await run({ action: "mode", baseline, mode }, "已读回确认工作模式。");
    } else if (minutes != null) {
      const result = await run(
        { action: "standby", baseline: minutes, minutes: draft },
        "已读回确认待机时间。",
      );
      setMinutes(result?.minutes);
    }
  }
  return (
    <div className="control-stack">
      <dl className="key-value-summary">
        <dt>当前模式</dt>
        <dd>{actual == null ? "未读取" : modeNames[actual]}</dd>
        <dt>编辑模式</dt>
        <dd>{modeNames[mode]}</dd>
        <dt>待机时间</dt>
        <dd>{minutes == null ? "未读取" : title(minutes)}</dd>
      </dl>
      <button
        className="secondary-button"
        disabled={busy || actual == null || actual === mode}
        onClick={() => {
          if (actual != null) {
            setBaseline(actual);
            ask("mode");
          }
        }}
      >
        {mode === actual ? "键盘正在使用此模式" : "切换键盘到此模式"}
      </button>
      <label className="field-label">
        自动待机
        <select
          disabled={busy || minutes == null}
          value={minutes == null ? "" : draft}
          onChange={(e) => setDraft(+e.target.value)}
        >
          {minutes == null && <option value="">请先读取</option>}
          {[0, 30, 60, 120].map((v) => (
            <option key={v} value={v}>
              {title(v)}
            </option>
          ))}
        </select>
      </label>
      <div className="voice-actions">
        <button className="secondary-button" disabled={busy} onClick={read}>
          读取待机时间
        </button>
        <button
          className="primary-button"
          disabled={busy || minutes == null || draft === minutes}
          onClick={() => ask("standby")}
        >
          保存待机时间
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {confirm && (
        <Confirm
          title={confirm === "mode" ? "切换工作模式" : "修改待机时间"}
          detail={
            device.name +
            " · " +
            (confirm === "mode"
              ? modeNames[baseline] + " → " + modeNames[mode]
              : title(minutes ?? 0) + " → " + title(draft))
          }
          close={() => ask(undefined)}
          submit={submit}
        />
      )}
    </div>
  );
}
export function RenameControl(scope: Scope) {
  const { device } = scope;
  const [draft, edit] = useState(device.name);
  const [confirm, ask] = useState(false);
  const { run, busy, message } = useControls(scope);
  const name = draft.trim(),
    bytes = new TextEncoder().encode(name).length;
  return (
    <details className="rename-keyboard">
      <summary>修改设备名称</summary>
      <div className="voice-actions">
        <input
          aria-label="设备新名称"
          value={draft}
          onChange={(e) => edit(e.target.value)}
        />
        <span>{bytes} / 15 字节</span>
        <button
          className="secondary-button"
          disabled={
            busy ||
            !bytes ||
            bytes > 15 ||
            name === device.name ||
            /\p{Cc}/u.test(name)
          }
          onClick={() => ask(true)}
        >
          提交名称
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {confirm && (
        <Confirm
          title="修改蓝牙设备名"
          detail={
            device.name + " → " + name + "。修改后请重新扫描确认广播名称。"
          }
          close={() => ask(false)}
          submit={() =>
            void run(
              { action: "rename", name },
              "键盘已应答，请重新扫描核对名称。",
            )
          }
        />
      )}
    </details>
  );
}
const stateKeys = [
  "notification",
  "permissionRequest",
  "postToolUse",
  "preToolUse",
  "sessionStart",
  "stop",
  "taskCompleted",
  "userPromptSubmit",
  "sessionEnd",
] as const;
export function LightEditor({
  mode,
  lights,
  brightness,
  ...scope
}: Scope & {
  mode: number;
  lights?: { state: string; effect: string }[];
  brightness: number | null;
}) {
  const { run, busy, message } = useControls(scope);
  const [values, setValues] = useState<number[]>();
  const [editing, setEditing] = useState(false);
  const [state, selectState] = useState(0);
  const [effect, setEffect] = useState(0);
  const [confirm, ask] = useState(false);
  const [preview, show] = useState(false);
  const { runtime, device } = scope;
  const generation = runtime.generation,
    id = device.deviceId,
    connection = device.information?.connectionId;
  const choices = Object.keys(effects);
  const items =
    values?.map((v, i) => ({ state: stateKeys[i], effect: choices[v] })) ??
    lights;
  const baseline = values?.[state];
  const pendingPreview = useRef(false);
  useEffect(() => {
    if (!preview) return;
    const timeout = setTimeout(() => {
      pendingPreview.current = false;
      show(false);
    }, 5100);
    return () => clearTimeout(timeout);
  }, [preview]);
  useEffect(
    () => () => {
      if (pendingPreview.current && connection)
        void deviceControl(generation, id, connection, {
          action: "stopPreview",
        }).catch(() => {});
    },
    [generation, id, connection],
  );
  async function read() {
    setValues(undefined);
    const result = await run({ action: "readLights", mode });
    if (result?.effects?.length === 9) {
      setValues(result.effects);
      setEffect(result.effects[state]);
      setEditing(true);
    }
  }
  async function stop() {
    if (await run({ action: "stopPreview" })) {
      pendingPreview.current = false;
      show(false);
    }
  }
  async function submit() {
    if (baseline == null || !values) return;
    const result = await run(
      { action: "light", mode, state, baseline, effect },
      "灯效已写入并读回确认。",
    );
    if (result?.effect === effect) {
      setValues(values.map((v, i) => (i === state ? effect : v)));
      setEditing(false);
    } else setValues(undefined);
  }
  return (
    <div className="control-stack">
      {!editing ? (
        <LightSummary lights={items} />
      ) : (
        <>
          <label className="field-label">
            工作状态
            <select
              disabled={busy || preview}
              value={state}
              onChange={(e) => {
                const i = +e.target.value;
                selectState(i);
                setEffect(values?.[i] ?? 0);
              }}
            >
              {stateKeys.map((key, i) => (
                <option value={i} key={key}>
                  {states[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            灯光效果
            <select
              disabled={busy || preview}
              value={effect}
              onChange={(e) => setEffect(+e.target.value)}
            >
              {choices.map((key, i) => (
                <option key={key} value={i}>
                  {effects[key]}
                </option>
              ))}
            </select>
          </label>
          <div className="voice-actions">
            <button
              className="secondary-button"
              disabled={busy || !effect}
              onClick={async () => {
                if (preview) return stop();
                pendingPreview.current = true;
                if (
                  await run({
                    action: "preview",
                    effect,
                    brightness: brightness ?? 35,
                  })
                ) {
                  show(true);
                } else pendingPreview.current = false;
              }}
            >
              {preview ? "停止预览" : "在键盘预览"}
            </button>
            <button
              className="primary-button"
              disabled={
                busy || baseline == null || baseline === effect || preview
              }
              onClick={() => ask(true)}
            >
              保存灯效
            </button>
            <button
              className="secondary-button"
              disabled={busy || preview}
              onClick={() => setEditing(false)}
            >
              返回
            </button>
          </div>
        </>
      )}
      <button className="text-button" disabled={busy || preview} onClick={read}>
        {busy ? "处理中…" : editing ? "重新读取灯效" : "读取并编辑灯效"}
      </button>
      {message && <p role="status">{message}</p>}
      {confirm && baseline != null && (
        <Confirm
          title="修改当前灯效"
          detail={[
            device.name,
            modeNames[mode],
            states[stateKeys[state]],
            effects[choices[baseline]] + " → " + effects[choices[effect]],
          ].join(" · ")}
          close={() => ask(false)}
          submit={submit}
        />
      )}
    </div>
  );
}

const restoreLabels = {
  never: "从未恢复",
  inProgress: "恢复中",
  incomplete: "上次未完成",
  complete: "键盘报告恢复完成",
  storageUnavailable: "存储不可用",
  unsupported: "不支持",
};
export function RestoreControl(scope: Scope) {
  const { run, busy, message } = useControls(scope);
  const [snapshot, setSnapshot] = useState<RestoreStatus>();
  const [usb, power] = useState(false);
  const [confirm, ask] = useState(false);
  const [match, review] = useState<boolean>();
  const canStart =
    !!snapshot?.handled &&
    ["never", "incomplete", "complete"].includes(snapshot.state) &&
    snapshot.attempt < 4294967295;
  async function execute(command: DeviceControl) {
    power(false);
    ask(false);
    setSnapshot(undefined);
    review(undefined);
    const result = await run(command);
    setSnapshot(result?.restore);
    review(result?.defaultsMatch);
  }
  return (
    <section className="control-stack" data-retain-webview={busy}>
      <h3>{scope.device.name}</h3>
      <p>
        会覆盖四个模式的按键、语音路由、拨杆、待机、灯效和屏幕资源。请先备份配置，并保持
        USB 供电。
      </p>
      <div className="voice-actions">
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() => execute({ action: "readRestore" })}
        >
          读取恢复状态
        </button>
        {snapshot?.handled && snapshot.state === "complete" && (
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() =>
              execute({ action: "verifyRestore", baseline: snapshot })
            }
          >
            只读核对默认值
          </button>
        )}
      </div>
      {busy && <p role="status">正在与键盘通信，请保持连接…</p>}
      {snapshot && (
        <p role="status">
          {restoreLabels[snapshot.state]} · 第 {snapshot.attempt} 次
          {snapshot.state === "complete" &&
            (match == null
              ? "，请核对默认值"
              : match
                ? "，按键、语音、灯光和屏幕等默认值已核对"
                : "，当前设置与默认值有差异")}
        </p>
      )}
      {message && <p role="alert">{message}</p>}
      {canStart && (
        <>
          <label>
            <input
              type="checkbox"
              checked={usb}
              onChange={(e) => power(e.target.checked)}
            />{" "}
            已连接 USB 电源，已备份需要保留的配置
          </label>
          <button
            className="secondary-button"
            disabled={!usb || busy}
            onClick={() => ask(true)}
          >
            恢复默认配置
          </button>
        </>
      )}
      {confirm && snapshot && (
        <Dialog
          title="确认恢复出厂设置"
          initialFocus="action"
          onClose={() => ask(false)}
          actions={
            <>
              <button className="secondary-button" onClick={() => ask(false)}>
                取消
              </button>
              <button
                className="primary-button"
                disabled={!usb || busy}
                onClick={() =>
                  execute({
                    action: "restore",
                    baseline: snapshot,
                    confirmed: true,
                    usbPowerConfirmed: true,
                  })
                }
              >
                确认恢复
              </button>
            </>
          }
        >
          <p>
            将清除 {scope.device.name}{" "}
            的自定义设置，无法撤销。断线后请先读取状态。
          </p>
        </Dialog>
      )}
    </section>
  );
}

export function TaskPresentation({
  disabled,
  ...scope
}: Scope & { disabled: boolean }) {
  const { run, busy, message } = useControls(scope);
  const [confirm, ask] = useState<boolean>();
  const name = (multi: boolean) => (multi ? "多任务" : "单任务");
  const apply = (multi: boolean) =>
    run(
      { action: "presentation", multi },
      "已收到" + name(multi) + "显示命令的应答，请观察键盘。",
    );
  return (
    <div className="approval-card control-stack" data-retain-webview={busy}>
      <h3>键盘任务显示</h3>
      <p>
        单任务跟随当前工具事件。多任务最多同时显示四个会话，优先显示待审批请求。重连后请重新选择。
      </p>
      <div className="voice-actions">
        {[false, true].map((multi) => (
          <button
            key={String(multi)}
            disabled={busy || disabled}
            className="secondary-button"
            onClick={() => ask(multi)}
          >
            切换到{name(multi)}
          </button>
        ))}
      </div>
      {busy && <p role="status">正在核对固件、亮度和 19 个画面位置…</p>}
      {message && <p role="status">{message}</p>}
      {confirm !== undefined && (
        <Confirm
          title="切换键盘任务显示"
          detail={
            scope.device.name +
            " · " +
            name(confirm) +
            "。会切换键盘显示方式，已保存的图片和按键保持不变。"
          }
          close={() => ask(undefined)}
          submit={() => void apply(confirm)}
        />
      )}
    </div>
  );
}
