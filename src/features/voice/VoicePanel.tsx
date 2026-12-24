import { useInput, InputProgress } from "../../platform/macos/InputSettings";
import { platform } from "../../platform";
import { LocalSpeech } from "../../platform/windows/LocalSpeech";
import { VoiceSetupPanel } from "./VoiceSetupPanel";
import { ahaTypeError } from "../ahatype/model";
import { DeferredTranscripts } from "./DeferredTranscripts";
import { useState } from "react";
import type {
  ClientView,
  VoicePreferences,
  VoiceView,
} from "../../runtime/types";
import {
  describeError,
  voiceRequest,
  openSystemSettings,
  type SettingsPane,
} from "../../runtime/client";

const statuses: Record<string, string> = {
  unavailable: "语音组件未就绪",
  idle: "就绪",
  recording: "正在录音",
  finalizing: "正在完成转写",
  processing: "AhaType 整理中",
  inserting: "正在输出",
  completed: "转写完成",
  failed: "未完成",
};
export function voiceStatus(view?: VoiceView | null) {
  if (platform.localWhisper && view?.status === "idle") {
    if (view.speech === "loading" || view.speech === "downloading")
      return "正在准备模型";
    if (view.speech !== "granted") return "模型未就绪";
    if (view.microphone !== "granted") return "麦克风未就绪";
  }
  return statuses[view?.status ?? "unavailable"] ?? view?.status ?? "未就绪";
}
const permissions: Record<string, string> = {
  unknown: "未知",
  notDetermined: "待授权",
  granted: "已授权",
  denied: "未授权",
};
const errors: Record<string, string> = {
  VOICE_UNAVAILABLE: "语音组件未就绪，请更新并重启 Runtime。",
  VOICE_PERMISSION_REQUIRED: platform.localWhisper
    ? "请先准备本地模型并检查默认麦克风。"
    : "请先授予麦克风与语音识别权限。",
  VOICE_MICROPHONE_DENIED: "请在 Windows 设置中允许桌面应用访问麦克风。",
  VOICE_DEVICE_NOT_READY:
    "关联键盘尚未连接，或当前模式尚未读取。请连接后再保存。",
  VOICE_INPUT_REQUIRED: "请启用后台输入监听，并选择当前 AhaKey 输入设备。",
  VOICE_INPUT_NOT_READY: "请先松开键盘按键，确认输入监听正常后再启用。",
  VOICE_INPUT_LOST:
    "输入设备断开或监听停止，等待已绑定设备恢复；没有稳定身份时请重新选择。",
  VOICE_BUSY: "当前语音会话尚未结束。",
  VOICE_SESSION_CHANGED: "语音会话已变化，请查看当前状态。",
  VOICE_OFFLINE_UNAVAILABLE: "当前语言没有可用的本机识别能力。",
  VOICE_RECOGNIZER_UNAVAILABLE: "当前语言的语音识别暂不可用。",
  VOICE_MICROPHONE_UNAVAILABLE: "没有可用的麦克风输入。",
  VOICE_RECORDING_FAILED: "无法启动麦克风录音。",
  VOICE_RECOGNITION_FAILED: platform.localWhisper
    ? "本地转写失败，请重新试录。"
    : "语音识别失败，请检查权限与网络后重试。",
  VOICE_FINALIZATION_TIMEOUT: "等待最终转写超时，结果没有自动输出。",
  VOICE_NO_SPEECH: "没有识别到语音。",
};
const outputs: Record<string, string> = {
  pasteSent: "已向原输入框发送粘贴",
  copied: "已复制",
  targetChanged: "输入位置已变化，请复制结果",
  permissionRequired: "自动输入需要辅助功能权限",
  secureField: "密码输入框不自动填入，请手动处理",
  copyFailed: "复制失败",
  insertFailed: platform.localWhisper
    ? "自动粘贴失败，请复制结果。"
    : "无法发送粘贴",
};

export function VoicePanel({
  runtime,
  embedded = false,
}: {
  runtime: ClientView;
  embedded?: boolean;
}) {
  const monitor = useInput();
  const view = runtime.inspection?.snapshot.voice;
  const preferences = view?.preferences ?? {
    enabled: false,
    inputDeviceId: null,
    trigger: "hold" as const,
    locale: "zh-CN",
    autoInsert: false,
    onDeviceOnly: false,
  };
  // Runtime owns unchanged values; keep only the fields the user actually edited.
  const [edits, setEdits] = useState<Partial<VoicePreferences>>({});
  const draft: VoicePreferences = { ...preferences, ...edits };
  function setDraft(next: VoicePreferences) {
    setEdits(
      Object.fromEntries(
        Object.entries(next).filter(
          ([key, value]) =>
            !Object.is(value, preferences[key as keyof VoicePreferences]),
        ),
      ),
    );
  }
  const [requestBusy, setBusy] = useState(false);
  const busy =
    requestBusy ||
    !!runtime.inspection?.snapshot.operations.some(
      (op) =>
        op.voiceInitialization && ["accepted", "running"].includes(op.status),
    );
  const [error, setError] = useState<string | null>(null);
  const connected = runtime.status === "connected";
  const supported = runtime.inspection?.methods.includes("voice.control");
  const combined = view?.supportedTriggers?.includes("combined") === true;
  const threshold = draft.longPressThresholdMs ?? 500;
  const validThreshold =
    Number.isInteger(threshold) && threshold >= 200 && threshold <= 2000;
  const active =
    view?.pressPending ||
    ["recording", "finalizing", "processing", "inserting"].includes(
      view?.status ?? "",
    );
  const ready = connected && supported && view?.available;
  const canRecord =
    ready &&
    (!platform.localWhisper ||
      (view.microphone === "granted" && view.speech === "granted"));
  async function run(
    method: "voice.configure" | "voice.control",
    params: unknown,
  ) {
    setBusy(true);
    setError(null);
    try {
      await voiceRequest(runtime.generation, method, params);
      if (method === "voice.configure") setEdits({});
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      setError((code && errors[code]) || describeError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function openPermission(pane: SettingsPane) {
    setBusy(true);
    setError(null);
    try {
      await openSystemSettings(pane);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }
  const control = (action: string) =>
    run("voice.control", { action, sessionId: view?.sessionId ?? null });
  const hasSetup =
    !platform.localWhisper &&
    runtime.inspection?.methods.includes("voice.setup") &&
    runtime.inspection.methods.includes("configuration.readComponent");
  const setup = hasSetup && (
    <VoiceSetupPanel
      runtime={runtime}
      busy={busy}
      embedded={embedded}
      onBusyChange={setBusy}
    />
  );
  if (embedded && hasSetup) return setup;
  return (
    <section
      className="voice-panel"
      data-retain-webview={
        busy ||
        (!!view &&
          (Object.keys(draft) as (keyof VoicePreferences)[]).some(
            (key) => draft[key] !== view.preferences[key],
          ))
      }
    >
      {setup}
      {!supported ? (
        <p className="inline-notice">请连接支持语音输入的新版 Runtime。</p>
      ) : null}
      {supported && !view?.available ? (
        <p className="inline-notice">
          语音组件未就绪；模拟 Runtime 不启动真实麦克风。
        </p>
      ) : null}
      {view?.pressPending ? (
        <p role="status">语音键已按下，正在判断短按或长按…</p>
      ) : null}
      {view?.gesture && active ? (
        <p role="status">
          {view.gesture === "longPress"
            ? "长按录音，松开结束"
            : "短按录音，再次短按结束"}
        </p>
      ) : null}
      {platform.localWhisper ? (
        <LocalSpeech
          view={view}
          disabled={!ready || busy || !!active}
          control={control}
          openMicrophone={() => openPermission("microphone")}
        />
      ) : (
        <div className="system-card">
          <h3>权限</h3>
          {!embedded && !hasSetup && (
            <InputProgress disabled={busy || !!active} />
          )}
          <dl className="permission-list" aria-live="polite">
            <div>
              <dt>输入监控</dt>
              <dd>
                {connected
                  ? (permissions[
                      runtime.inspection?.snapshot.input?.permission ??
                        "unknown"
                    ] ?? "状态未知")
                  : "状态未知"}
              </dd>
            </div>
            <div>
              <dt>麦克风</dt>
              <dd>
                {connected && view?.available
                  ? permissions[view.microphone ?? "unknown"]
                  : "状态未知"}
              </dd>
            </div>
            <div>
              <dt>语音识别</dt>
              <dd>
                {connected && view?.available
                  ? permissions[view.speech ?? "unknown"]
                  : "状态未知"}
              </dd>
            </div>
            <div>
              <dt>辅助功能</dt>
              <dd>
                {!connected || !view?.available
                  ? "状态未知"
                  : view.accessibility
                    ? "已授权"
                    : "未授权"}
              </dd>
            </div>
          </dl>
          <div className="voice-actions">
            <button
              disabled={
                !ready ||
                busy ||
                (active &&
                  !["finalizing", "processing"].includes(view?.status ?? ""))
              }
              onClick={() => control("permissions")}
            >
              请求麦克风与语音权限
            </button>
            <button
              disabled={busy || !monitor.canGuide}
              onClick={() => openPermission("inputMonitoring")}
            >
              {connected &&
              runtime.inspection?.snapshot.input?.permission === "granted"
                ? "查看输入监控设置"
                : "拖拽授权输入监控"}
            </button>
            <button
              disabled={busy || !monitor.canGuide}
              onClick={() => openPermission("accessibility")}
            >
              {connected && view?.available && view.accessibility
                ? "查看辅助功能设置"
                : "拖拽授权辅助功能"}
            </button>
          </div>
          <details className="secondary-details">
            <summary>打开系统权限设置</summary>
            <div className="voice-actions">
              <button
                disabled={busy}
                onClick={() => openPermission("microphone")}
              >
                麦克风设置
              </button>
              <button
                disabled={busy}
                onClick={() => openPermission("speechRecognition")}
              >
                语音识别设置
              </button>
              <button
                disabled={!ready || busy}
                onClick={() => control("refresh")}
              >
                刷新权限
              </button>
            </div>
          </details>
        </div>
      )}
      <div className="system-card">
        <h3>试录</h3>
        <p role="status">
          {view?.capturePhase === "starting"
            ? "正在启动麦克风，就绪后说话"
            : voiceStatus(view)}
          ， 按键录音{view?.preferences.enabled ? "已启用" : "未启用"}
        </p>
        <div className="voice-actions">
          <button
            disabled={
              !canRecord ||
              busy ||
              (active &&
                !["finalizing", "processing"].includes(view?.status ?? ""))
            }
            onClick={() => control("start")}
          >
            开始试录
          </button>
          <button
            disabled={!ready || busy || view?.status !== "recording"}
            onClick={() => control("stop")}
          >
            结束录音
          </button>
          <button
            disabled={!connected || busy || !view?.sessionId}
            onClick={() => control("cancel")}
          >
            取消 / 清除
          </button>
          <button
            disabled={
              !ready ||
              busy ||
              view?.status !== "completed" ||
              !view?.text ||
              view?.requiresReview
            }
            onClick={() => control("copy")}
          >
            复制结果
          </button>
        </div>
        <p className="field-hint">仅预览，最长 120 秒。</p>
        {view?.processingError && (
          <p className="inline-notice" role="status">
            {ahaTypeError(view.processingError)}已保留本地原文。
          </p>
        )}
        <textarea
          aria-label="语音转写结果"
          readOnly
          value={view?.text ?? ""}
          rows={4}
        />
        {view?.requiresReview ? (
          <p className="inline-notice">
            这段转写需要核对，请在下方保留列表中编辑并复制。
          </p>
        ) : null}
        {view?.output ? <p>{outputs[view.output] ?? view.output}</p> : null}
      </div>
      <DeferredTranscripts runtime={runtime} />
      <fieldset disabled={!ready || busy || active}>
        <legend>按键录音设置</legend>
        <label>
          输入设备
          <select
            aria-label="输入设备"
            value={draft.inputDeviceId ?? ""}
            onChange={(e) =>
              setDraft({ ...draft, inputDeviceId: e.target.value || null })
            }
          >
            <option value="">请选择 AhaKey 输入设备</option>
            {(runtime.inspection?.snapshot.input?.devices ?? []).map(
              (device) => (
                <option key={device.inputDeviceId} value={device.inputDeviceId}>
                  {device.name} · {device.inputDeviceId}
                </option>
              ),
            )}
          </select>
        </label>
        <p className="field-hint">
          {platform.localWhisper
            ? "在当前模式将 Voice 键设为“本地转写 · F18”，再选择对应输入设备和关联键盘。"
            : "Voice 键需设为 F18。"}
        </p>
        {combined ? (
          <>
            <label>
              关联键盘
              <select
                aria-label="语音关联键盘"
                value={draft.deviceId ?? ""}
                onChange={(event) =>
                  setDraft({ ...draft, deviceId: event.target.value || null })
                }
              >
                <option value="">仅使用输入来源</option>
                {(runtime.inspection?.snapshot.devices ?? []).map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.name} · {device.deviceId}
                  </option>
                ))}
                {draft.deviceId &&
                !runtime.inspection?.snapshot.devices.some(
                  (device) => device.deviceId === draft.deviceId,
                ) ? (
                  <option value={draft.deviceId}>
                    等待已关联键盘 · {draft.deviceId}
                  </option>
                ) : null}
              </select>
            </label>
            <p className="field-hint">
              选择同一台键盘，让语音键状态跟随键盘的连接与模式。
            </p>
            {view?.preferences.enabled && view.routeReady === false ? (
              <p className="inline-notice" role="status">
                等待关联键盘连接并读取当前模式，Voice 键暂未就绪。
              </p>
            ) : null}
          </>
        ) : null}
        <label>
          录音方式
          <select
            aria-label="录音方式"
            value={draft.trigger}
            onChange={(e) =>
              setDraft({
                ...draft,
                trigger: e.target.value as VoicePreferences["trigger"],
              })
            }
          >
            {combined ? (
              <option value="combined">短按切换，长按松开结束</option>
            ) : null}
            <option value="hold">按住录音，松开结束</option>
            <option value="toggle">点击开始，再次点击结束</option>
          </select>
        </label>
        {combined &&
        draft.trigger === "combined" &&
        !(
          platform.localWhisper &&
          view?.appliedRoute?.settings.preset === "appTranscription" &&
          view.preferences.deviceId === draft.deviceId
        ) ? (
          <>
            <label>
              长按判定时间（毫秒）
              <input
                aria-label="长按判定时间（毫秒）"
                type="number"
                min={200}
                max={2000}
                step={50}
                value={threshold}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    longPressThresholdMs: event.target.valueAsNumber,
                  })
                }
              />
            </label>
            <p className="field-hint">
              短按后开始录音，再短按结束；持续按住达到设定时间后开始录音，松开结束。可设为
              200–2000 毫秒。
            </p>
          </>
        ) : null}
        <label>
          识别语言
          <select
            aria-label="识别语言"
            value={draft.locale}
            onChange={(e) => setDraft({ ...draft, locale: e.target.value })}
          >
            <option value="zh-CN">普通话</option>
            <option value="en-US">English</option>
            <option value="zh-TW">中文（台湾）</option>
            <option value="ja-JP">日本語</option>
          </select>
        </label>
        {!platform.localWhisper && (
          <>
            <label className="voice-check">
              <input
                type="checkbox"
                checked={draft.onDeviceOnly}
                onChange={(e) =>
                  setDraft({ ...draft, onDeviceOnly: e.target.checked })
                }
              />
              仅本机识别
            </label>
            <p className="field-hint">
              关闭后，Apple Speech 可能联网处理音频。
            </p>
          </>
        )}
        <label className="voice-check">
          <input
            type="checkbox"
            checked={draft.autoInsert}
            onChange={(e) =>
              setDraft({ ...draft, autoInsert: e.target.checked })
            }
          />
          按键录音结束后输入到当前文本框
        </label>
        {platform.localWhisper && draft.autoInsert && (
          <p className="field-hint">
            仅实体 Voice
            键录音会自动粘贴。请保持原输入框的焦点，密码框或无法确认的输入位置会跳过粘贴，可在此复制结果。
          </p>
        )}
        <label className="voice-check">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />
          启用 Voice 键录音
        </label>
        <button
          className="primary-button"
          disabled={
            (combined && !validThreshold) || (draft.enabled && !canRecord)
          }
          onClick={() =>
            run(
              "voice.configure",
              platform.localWhisper ? { ...draft, onDeviceOnly: true } : draft,
            )
          }
        >
          保存录音设置
        </button>
      </fieldset>
      {error || view?.error ? (
        <p role="alert" className="inline-notice">
          {error ?? errors[view!.error!] ?? view?.error}
        </p>
      ) : null}
    </section>
  );
}
