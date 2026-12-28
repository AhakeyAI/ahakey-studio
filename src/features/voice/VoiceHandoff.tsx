import { voiceActivity } from "../../runtime/voiceState";
import { useState } from "react";
import type { ClientView, Device, Operation } from "../../runtime/types";
import {
  normalizeError,
  describeError,
  readOperation,
  voiceHandoff,
  type VoiceHandoffPreview,
  type VoiceHandoffRequest,
} from "../../runtime/client";
import { actionLabel } from "../keymap/ActionEditor";
import { modeNames } from "../workspace/model";
import { Dialog } from "../../components/Dialog";

type Choice = "local" | "cloud";
const messages: Record<string, string> = {
  VOICE_HANDOFF_INCOMPLETE: "四个模式尚未完整读取，请重新检查。",
  VOICE_HANDOFF_HOST_CHANGED: "本机语音设置已变化，请重新检查。",
  VOICE_PERMISSION_REQUIRED: "请授予麦克风、语音识别和辅助功能权限。",
  AHATYPE_LOGIN_REQUIRED: "请先登录 AhaType。",
  VOICE_BUSY: "请等待语音操作完成。",
  VOICE_INPUT_NOT_READY: "请松开按键并检查输入监听。",
  VOICE_HANDOFF_CONFLICT: "设备上的 Voice 绑定有变化，请重新读取。",
  CONNECTION_CHANGED: "连接已变化，请重新检查。",
};
export function VoiceHandoff({
  runtime,
  device,
}: {
  runtime: ClientView;
  device: Device;
}) {
  const snap = runtime.inspection?.snapshot;
  const voice = snap?.voice;
  const { active } = voiceActivity(voice);
  const connection = device.information?.connectionId;
  const [choice, choose] = useState<Choice>("local");
  const [input, pick] = useState(
    voice?.preferences.deviceId === device.deviceId
      ? (voice.preferences.inputDeviceId ?? "")
      : "",
  );
  const [preview, setPreview] = useState<VoiceHandoffPreview>();
  const [receipt, setReceipt] = useState<Operation>();
  const storageKey =
    "ahakey.voice-handoff.v1." + encodeURIComponent(device.deviceId);
  const [operationId, remember] = useState<string | null>(() => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const track = (id: string | null) => {
    remember(id);
    try {
      if (id) localStorage.setItem(storageKey, id);
      else localStorage.removeItem(storageKey);
    } catch {}
  };
  const [busy, working] = useState(false);
  const [error, warn] = useState("");
  const [confirm, show] = useState(false);
  const online =
    runtime.status === "connected" &&
    device.connectionState === "ready" &&
    !!connection;
  const known =
    snap?.operations.filter(
      (o) => o.deviceId === device.deviceId && o.voiceHandoff,
    ) ?? [];
  // A restored journal is sorted by operation ID, not by creation time.
  const running = known.find((o) => ["accepted", "running"].includes(o.status));
  const op =
    running ??
    known.find((o) => o.operationId === operationId) ??
    (receipt?.operationId === operationId ? receipt : undefined) ??
    (!operationId && known.length === 1 ? known[0] : undefined);
  const missing = !!operationId && !op;
  const pending = !!op && ["accepted", "running"].includes(op.status);
  async function recover() {
    if (!operationId || busy || !online) return;
    working(true);
    warn("");
    try {
      const result = await readOperation(runtime.generation, operationId);
      if (
        result.deviceId !== device.deviceId ||
        result.operationId !== operationId ||
        !result.voiceHandoff
      )
        throw new Error("不匹配的接管记录");
      setReceipt(result);
    } catch (e) {
      if (normalizeError(e).code === "OPERATION_NOT_FOUND") {
        track(null);
        setReceipt(undefined);
        warn("后台未记录这次操作。请先重新检查四模式现状。");
      } else warn(describeError(e));
    } finally {
      working(false);
    }
  }
  const status = op?.voiceHandoff;
  const hardware =
    online &&
    op?.status === "completed" &&
    status?.verifiedConnectionId === connection;
  const inputReady =
    snap?.input?.status === "listening" &&
    snap.input.permission === "granted" &&
    snap.input.devices.some((d) => d.inputDeviceId === input);
  const permission =
    voice?.available &&
    voice.microphone === "granted" &&
    voice.speech === "granted" &&
    voice.accessibility;
  const canSubmit = !!(
    online &&
    !active &&
    permission &&
    inputReady &&
    preview?.connectionId === connection &&
    preview?.deviceId === device.deviceId &&
    (choice === "local" || snap?.ahatype?.loggedIn)
  );
  const host = !!(
    status?.hostPrepared &&
    voice?.preferences.enabled &&
    voice.preferences.autoInsert &&
    voice.preferences.deviceId === device.deviceId &&
    voice.preferences.inputDeviceId === input &&
    inputReady &&
    permission &&
    voice.routeReady &&
    !!snap?.ahatype?.enabled === (status.choice === "cloud")
  );
  async function request(action: "prepare" | "apply" | "verify") {
    if (
      !online ||
      busy ||
      pending ||
      missing ||
      (active && action !== "verify")
    )
      return;
    let params: VoiceHandoffRequest;
    if (action === "prepare") {
      params = { action, deviceId: device.deviceId };
    } else if (action === "verify") {
      if (!op || !connection) return;
      params = {
        action,
        operationId: op.operationId,
        connectionId: connection,
      };
    } else {
      if (!canSubmit || !preview) return;
      params = {
        action,
        request: {
          ...preview,
          choice,
          inputDeviceId: input,
          confirmed: true,
          operationId: crypto.randomUUID(),
        },
      };
    }
    working(true);
    warn("");
    show(false);
    const nextId =
      params.action === "apply" ? params.request.operationId : undefined;
    if (nextId) {
      track(nextId);
      setReceipt(undefined);
    }
    setPreview(undefined);
    try {
      const value = await voiceHandoff(runtime.generation, params);
      if ("baseline" in value) {
        if (
          action !== "prepare" ||
          value.connectionId !== connection ||
          value.deviceId !== device.deviceId
        )
          throw new Error("连接已变化，请重新检查。");
        setPreview(value);
      } else {
        if (
          value.deviceId !== device.deviceId ||
          value.operationId !== (nextId ?? op?.operationId)
        )
          throw new Error("接管返回了其他任务");
        setReceipt(value);
        track(value.operationId);
      }
    } catch (e) {
      const failure = normalizeError(e);
      if (nextId && !failure.outcomeUnknown) track(operationId);
      warn(
        nextId && failure.outcomeUnknown
          ? "接管结果待核对，请先查询记录。"
          : (messages[failure.code] ?? describeError(e)),
      );
    } finally {
      working(false);
    }
  }
  return (
    <details className="handoff-card" data-retain-webview={busy || pending}>
      <summary>四模式 Voice 接管 · {device.name}</summary>
      <div className="control-stack">
        <p>
          将四个模式的 Voice 键设为
          F18，开启自动输入。短按开始或结束，长按说话，松开转写。其他按键保留。
        </p>
        <div className="voice-actions">
          <button
            className="secondary-button"
            disabled={!online || busy || pending || missing || active}
            onClick={() => request("prepare")}
          >
            检查四模式绑定
          </button>
          {missing && (
            <button
              className="secondary-button"
              disabled={!online || busy}
              onClick={recover}
            >
              查询上次接管记录
            </button>
          )}
          {status && (
            <button
              className="secondary-button"
              disabled={!online || busy || pending}
              onClick={() => request("verify")}
            >
              只读复核上次接管
            </button>
          )}
        </div>
        {active && <p>请先结束语音会话，再检查或接管 Voice 键。</p>}
        {known.length > 1 && (
          <label className="field-label">
            接管记录
            <select
              disabled={pending || busy || !!preview || missing}
              onChange={(e) => {
                track(e.target.value);
                setReceipt(undefined);
              }}
              value={op?.operationId ?? ""}
            >
              <option value="" disabled>
                选择要复核的记录
              </option>
              {known.map((o) => (
                <option key={o.operationId} value={o.operationId}>
                  {o.operationId}
                </option>
              ))}
            </select>
          </label>
        )}
        {status && (
          <p role="status">
            {pending
              ? "接管中 " + Math.round(100 * op!.progress) + "%"
              : hardware
                ? host
                  ? "四模式已核对，本机语音已就绪"
                  : "四模式已核对，请检查本机输入设备、语音路由和权限"
                : op?.errorCode
                  ? (messages[op.errorCode] ?? op.errorCode)
                  : "本次连接尚未复核"}
          </p>
        )}
        {(preview || status) && (
          <div>
            {(preview?.baseline ?? status!.before).keys.map((k) => (
              <div className="binding-line" key={k.mode}>
                <strong>{modeNames[k.mode]}</strong>
                <span>
                  {preview ? "当前" : "接管前"} · {actionLabel(k.action)}
                </span>
                <span>→ F18</span>
              </div>
            ))}
          </div>
        )}
        {preview && (
          <>
            <label className="field-label">
              接管使用的输入设备
              <select value={input} onChange={(e) => pick(e.target.value)}>
                <option value="">选择输入设备</option>
                {snap?.input?.devices.map((i) => (
                  <option key={i.inputDeviceId} value={i.inputDeviceId}>
                    {i.name} · {i.inputDeviceId}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              转写后处理
              <select
                value={choice}
                onChange={(e) => choose(e.target.value as Choice)}
              >
                <option value="local">直接输入，关闭 AhaType 云端整理</option>
                <option value="cloud">启用 AhaType 云端整理</option>
              </select>
            </label>
            {!permission && <p>请先允许麦克风、语音识别和辅助功能。</p>}
            {!inputReady && <p>请启用输入监听并选择键盘。</p>}
            {choice === "cloud" && !snap?.ahatype?.loggedIn && (
              <p>请先登录 AhaType。</p>
            )}
            <button
              className="primary-button"
              disabled={!canSubmit || busy}
              onClick={() => show(true)}
            >
              核对接管方案
            </button>
          </>
        )}
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
      </div>
      {confirm && (
        <Dialog
          title="确认接管四个 Voice 键"
          initialFocus="action"
          onClose={() => show(false)}
          actions={
            <>
              <button className="secondary-button" onClick={() => show(false)}>
                取消
              </button>
              <button
                className="primary-button"
                disabled={!canSubmit || busy}
                onClick={() => request("apply")}
              >
                确认接管
              </button>
            </>
          }
        >
          <p>
            {device.name} 的四个 Voice 键将改成
            F18，并开启短按、长按和自动输入。Runtime 会保留接管前的记录。
          </p>
          <p>
            {choice === "cloud"
              ? "全局开启 AhaType，转写文本将发往云端整理。"
              : "全局关闭 AhaType 整理，语音识别仍遵循当前 macOS 设置。"}
          </p>
        </Dialog>
      )}
    </details>
  );
}
