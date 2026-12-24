import { InputProgress, useInput } from "../../platform/macos/InputSettings";
import { VoiceInitializationPanel } from "./VoiceInitializationPanel";
import { useEffect, useRef, useState } from "react";
import type { ClientView, VoiceSetupPreview } from "../../runtime/types";
import {
  applyVoiceSetup,
  activateVoiceSetup,
  describeError,
  openSystemSettings,
  prepareVoiceSetup,
  voiceRequest,
  type SettingsPane,
} from "../../runtime/client";
import { readComponentForEditing } from "../../runtime/componentRead";
import { voicePresetName } from "../keymap/VoicePresetEditor";
import { modeNames } from "../workspace/KeyboardCanvas";
import { actionLabel } from "../keymap/ActionEditor";

const errors: Record<string, string> = {
  VOICE_SETUP_CHANGED: "键盘或语音方案已变化，请重新读取四个模式。",
  VOICE_SETUP_INCOMPLETE:
    "部分模式尚未完整读取，请重新读取；已有键盘设置会保留。",
  VOICE_INPUT_REQUIRED: "请选择同一台 AhaKey 的输入设备。",
  VOICE_INPUT_NOT_READY: "请开启输入监控并松开所有按键，再重试。",
  VOICE_BUSY: "请先结束录音并松开语音键。",
};
export function VoiceSetupPanel({
  runtime,
  busy,
  onBusyChange: setBusy,
  embedded,
}: {
  runtime: ClientView;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  embedded: boolean;
}) {
  const monitor = useInput();
  const view = runtime.inspection?.snapshot.voice;
  const devices = runtime.inspection?.snapshot.devices ?? [];
  const input = monitor.input;
  const [deviceId, setDeviceId] = useState(
    view?.preferences.deviceId ??
      (devices.length === 1 ? devices[0].deviceId : ""),
  );
  const [chosenInput, setInputId] = useState<string | null>(
    view?.preferences.inputDeviceId ?? null,
  );
  const singleSource =
    devices.length === 1 &&
    input?.devices.length === 1 &&
    input.status === "listening" &&
    input.permission === "granted";
  const inputId =
    chosenInput ?? (singleSource ? input.devices[0].inputDeviceId : "");
  useEffect(() => {
    if (!deviceId && devices.length === 1) setDeviceId(devices[0].deviceId);
  }, [devices, deviceId]);
  const [autoInsert, setAutoInsert] = useState(true);
  const [plan, setPlan] = useState<VoiceSetupPreview | null>(null);
  const [progress, setProgress] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null);
  const live = useRef(runtime),
    target = useRef(deviceId),
    alive = useRef(true),
    serial = useRef(0);
  live.current = runtime;
  target.current = deviceId;
  const device = devices.find((d) => d.deviceId === deviceId);
  const connection = device?.information?.connectionId;
  const connected =
    runtime.status === "connected" &&
    device?.connectionState === "ready" &&
    !!connection;
  const active =
    view?.pressPending ||
    ["recording", "finalizing", "processing", "inserting"].includes(
      view?.status ?? "",
    );
  const complete =
    plan?.modes.length === 4 && plan.modes.every((m) => !!m.route);
  const app = plan?.modes.some(
    (m) => m.route?.settings.preset === "appTranscription",
  );
  const fn = plan?.modes.some((m) => m.route?.settings.preset === "fnGlobe");
  const system = plan?.modes.some(
    (m) => m.route?.settings.preset === "systemDictation",
  );
  const sourceReady =
    input?.status === "listening" &&
    input.permission === "granted" &&
    input.devices.some((d) => d.inputDeviceId === inputId);
  const speechReady =
    !app ||
    (!!view?.available &&
      view.microphone === "granted" &&
      view.speech === "granted" &&
      (!autoInsert || view.accessibility));
  const canApply =
    connected &&
    complete &&
    sourceReady &&
    speechReady &&
    (!fn || !!view?.available) &&
    !confirmed &&
    !busy &&
    !active &&
    plan?.connectionId === connection;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      serial.current++;
      setBusy(false);
    };
  }, [setBusy]);
  useEffect(() => {
    setPlan(null);
    setNotice(null);
    setError(null);
    setConfirmed(false);
    serial.current++;
  }, [runtime.generation, deviceId, connection]);
  function failure(cause: unknown) {
    const code = (cause as { code?: string }).code;
    if (code === "VOICE_SETUP_CHANGED") setPlan(null);
    setError((code && errors[code]) || describeError(cause));
  }
  async function read() {
    if (!connected || busy || active) return;
    const ticket = ++serial.current,
      generation = runtime.generation,
      id = deviceId,
      epoch = connection;
    const current = () =>
      alive.current &&
      serial.current === ticket &&
      live.current.generation === generation &&
      live.current.status === "connected" &&
      target.current === id &&
      live.current.inspection?.snapshot.devices.some(
        (d) =>
          d.deviceId === id &&
          d.connectionState === "ready" &&
          d.information?.connectionId === epoch,
      ) === true;
    setBusy(true);
    setPlan(null);
    setConfirmed(false);
    setError(null);
    setNotice(null);
    try {
      for (let mode = 0; mode < 4; mode++) {
        setProgress(mode + 1);
        await readComponentForEditing(
          generation,
          id,
          { type: "key", mode, index: 0 },
          current,
        );
      }
      if (!current()) return;
      const preview = await prepareVoiceSetup(generation, id);
      if (current()) setPlan(preview);
    } catch (cause) {
      if (current()) failure(cause);
    } finally {
      if (alive.current) {
        setBusy(false);
        setProgress(0);
      }
    }
  }
  async function enable() {
    if (!plan || !canApply) return;
    const ticket = ++serial.current,
      generation = runtime.generation;
    const current = () =>
      alive.current &&
      serial.current === ticket &&
      live.current.generation === generation &&
      live.current.status === "connected" &&
      target.current === plan.deviceId &&
      live.current.inspection?.snapshot.devices.some(
        (d) =>
          d.deviceId === plan.deviceId &&
          d.connectionState === "ready" &&
          d.information?.connectionId === plan.connectionId,
      ) === true;
    setBusy(true);
    setError(null);
    setNotice(null);
    let saved = false;
    try {
      await applyVoiceSetup(generation, plan);
      saved = true;
      if (!current()) return;
      await activateVoiceSetup(generation, plan, inputId, autoInsert);
      if (current()) {
        setConfirmed(true);
        setNotice(
          "四模式方案已保存，语音键处理已开启。请按实体语音键验证当前模式。",
        );
      }
    } catch (cause) {
      if (current()) {
        failure(cause);
        if ((cause as { outcomeUnknown?: boolean }).outcomeUnknown) {
          setNotice(
            saved
              ? "模式方案已保存，输入设备启用结果待确认。请重新读取后核对。"
              : "语音方案保存结果待确认。请重新读取后核对。",
          );
          setPlan(null);
        } else if (saved) {
          setNotice("模式方案已保存，输入设备尚未启用。请重新读取后重试。");
          setPlan(null);
        }
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function permission(
    pane?: SettingsPane,
    action: "permissions" | "refresh" = "permissions",
  ) {
    if (busy || active) return;
    const generation = runtime.generation;
    setBusy(true);
    setError(null);
    try {
      if (pane) await openSystemSettings(pane);
      else
        await voiceRequest(runtime.generation, "voice.control", {
          action,
          sessionId: null,
        });
    } catch (cause) {
      if (alive.current && live.current.generation === generation)
        failure(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="system-card voice-setup" aria-label="首次配置语音键">
      <h3>首次配置语音键</h3>
      {!embedded && <InputProgress disabled={busy || !!active} />}
      {sourceReady && !confirmed && (
        <p className="field-hint">
          {plan
            ? "请核对键位与输入设备，确认后即可启用语音键。"
            : "请读取四个模式，核对键位后启用语音键。"}
        </p>
      )}
      <p>
        读取四个模式的现有设置，确认每个模式的用途，再关联同一台键盘的输入设备。
      </p>
      <label className="field-label">
        配置语音的键盘
        <select
          aria-label="配置语音的键盘"
          value={deviceId}
          disabled={busy || !!active}
          onChange={(e) => {
            setDeviceId(e.target.value);
            setInputId(null);
          }}
        >
          <option value="">请选择键盘</option>
          {devices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.name}
            </option>
          ))}
          {deviceId && !device && (
            <option value={deviceId}>等待已选键盘连接</option>
          )}
        </select>
      </label>
      {device && runtime.inspection?.methods.includes("voice.initialize") && (
        <VoiceInitializationPanel
          key={device.deviceId}
          runtime={runtime}
          device={device}
          busy={busy || !!active}
          onBusyChange={setBusy}
          onRead={() => {
            setPlan(null);
            setConfirmed(false);
          }}
        />
      )}
      <button
        className="secondary-button"
        disabled={!connected || busy || !!active}
        onClick={() => void read()}
      >
        {progress ? `读取模式 ${progress} / 4…` : "读取四模式语音方案"}
      </button>
      {plan && (
        <>
          <table className="voice-setup-modes">
            <thead>
              <tr>
                <th>模式</th>
                <th>语音键用途</th>
                <th>当前动作</th>
              </tr>
            </thead>
            <tbody>
              {plan.modes.map((m) => (
                <tr key={m.mode}>
                  <td>
                    {modeNames[m.mode]} · {m.mode + 1}
                  </td>
                  <td>
                    {m.route
                      ? voicePresetName(m.route.settings.preset)
                      : "尚未完整读取"}
                  </td>
                  <td>{m.route ? actionLabel(m.route.action) : "待核对"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!complete && (
            <p role="status">
              部分模式的语音状态尚未读到，请重新读取或检查固件支持。
            </p>
          )}
          {plan.modes.some((m) => m.legacyVoiceState === 2) && (
            <p className="field-hint">
              键盘当前使用全局 macOS 听写，四个模式均按系统语音键处理。
            </p>
          )}
          {system && (
            <div className="voice-actions">
              <button
                disabled={busy || !!active}
                onClick={() => void permission("dictation")}
              >
                系统听写设置
              </button>
              <button
                disabled={busy || !!active}
                onClick={() => void permission("siri")}
              >
                Siri 设置
              </button>
            </div>
          )}
        </>
      )}
      <label className="field-label">
        对应的输入设备
        <select
          aria-label="首次配置输入设备"
          value={inputId}
          disabled={busy || !!active}
          onChange={(e) => setInputId(e.target.value)}
        >
          <option value="">请选择同一台 AhaKey</option>
          {(input?.devices ?? []).map((d) => (
            <option key={d.inputDeviceId} value={d.inputDeviceId}>
              {d.name} · {d.inputDeviceId}
            </option>
          ))}
        </select>
      </label>
      {!sourceReady &&
        input?.status === "listening" &&
        input.permission === "granted" && (
          <p className="field-hint">
            请选择与上述键盘对应的输入设备，并松开所有实体按键。
          </p>
        )}
      {!embedded && (
        <div className="voice-actions">
          <button
            disabled={busy || !!active || !monitor.canGuide}
            onClick={() => void permission("inputMonitoring")}
          >
            {input?.permission === "granted"
              ? "查看输入监控设置"
              : "输入监控设置 · 拖拽授权"}
          </button>
          <button
            disabled={busy || !!active || !view?.available}
            onClick={() => void permission()}
          >
            请求麦克风与语音权限
          </button>
          <button
            disabled={busy || !!active || !monitor.canGuide}
            onClick={() => void permission("accessibility")}
          >
            {view?.available && view.accessibility
              ? "查看辅助功能设置"
              : "辅助功能设置 · 拖拽授权"}
          </button>
          <button
            disabled={busy || !!active || !view?.available}
            onClick={() => void permission(undefined, "refresh")}
          >
            重新检查权限
          </button>
        </div>
      )}
      {fn && !view?.available && (
        <p role="status">
          Fn/Globe 映射需要语音组件就绪；无需麦克风或语音识别授权。
        </p>
      )}
      {app && (
        <>
          <p role="status">
            麦克风：{view?.microphone === "granted" ? "已允许" : "待授权"}
            ；语音识别：{view?.speech === "granted" ? "已允许" : "待授权"}
            ；辅助功能：
            {!connected || !view?.available
              ? "状态未知"
              : view.accessibility
                ? "已允许"
                : "待授权"}
          </p>
          <label className="voice-check">
            <input
              type="checkbox"
              checked={autoInsert}
              disabled={busy || !!active}
              onChange={(e) => setAutoInsert(e.target.checked)}
            />
            将转写文字输入当前窗口
          </label>
        </>
      )}
      {!embedded && (
        <p className="field-hint">
          {monitor.canGuide &&
            (input?.permission !== "granted" || !view?.accessibility) &&
            "将浮窗图标拖入对应列表并开启开关，授权状态会自动更新。"}
          麦克风和语音识别请在系统弹窗中允许。
        </p>
      )}
      <button
        className="primary-button"
        disabled={!canApply}
        onClick={() => void enable()}
      >
        按读取方案启用语音键
      </button>
      {notice && (
        <p role="status" className="inline-notice">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="inline-notice">
          {error}
        </p>
      )}
    </section>
  );
}
