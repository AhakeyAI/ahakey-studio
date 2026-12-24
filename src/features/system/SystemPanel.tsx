import { platform } from "../../platform";
import { DeviceDiscovery } from "./DeviceDiscovery";
import {
  InputSettings,
  useInput,
  InputProgress,
} from "../../platform/macos/InputSettings";
import { ServicePanel } from "../../components/ServicePanel";
import { useState, useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  describeError,
  openSystemSettings,
  voiceRequest,
  type SettingsPane,
} from "../../runtime/client";
import type { ClientView } from "../../runtime/types";

const inputStatuses: Record<string, string> = {
  disabled: "未启用输入观察",
  starting: "正在启动",
  permissionRequired: "等待授权",
  permissionDenied: "权限未开启",
  deviceUnavailable: "等待键盘输入连接",
  listening: "正在观察键盘输入",
  error: "输入观察异常",
};
const permissionLabels: Record<string, string> = {
  unknown: "尚未核对",
  notDetermined: "尚未授权",
  denied: "未允许",
  granted: "已允许",
};
export function SystemPanel({
  runtime,
  guided = false,
}: {
  runtime: ClientView;
  guided?: boolean;
}) {
  const [busy, setBusy] = useState<SettingsPane | null>(null);
  const [error, setError] = useState<string | null>(null);
  const monitor = useInput();
  const [opened, setOpened] = useState<{
    pane: SettingsPane;
    generation: number;
    revision?: number;
  } | null>(null);
  const online = runtime.status === "connected";
  const input = monitor.input;
  const desktop = isTauri();
  const voice = online ? runtime.inspection?.snapshot.voice : undefined;
  const access = voice?.available ? voice.accessibility : undefined;
  const terminal = monitor.settings?.terminalAccessibility;
  const pane =
    online && opened?.generation === runtime.generation ? opened.pane : null;
  const checking =
    pane === "accessibility" &&
    opened?.revision !== undefined &&
    voice?.permissionRevision === opened.revision;
  const accessibility = checking ? undefined : access;
  const speechReady =
    voice?.available &&
    voice.microphone === "granted" &&
    voice.speech === "granted";
  async function requestSpeech() {
    setError(null);
    setBusy("microphone");
    try {
      await voiceRequest(runtime.generation, "voice.control", {
        action: "permissions",
        sessionId: null,
      });
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }
  const granted =
    (pane === "inputMonitoring" && input?.permission === "granted") ||
    (pane === "accessibility" && accessibility === true) ||
    (pane === "terminalAccessibility" && terminal === true);
  useEffect(() => {
    setOpened(null);
    setError(null);
  }, [runtime.generation, online]);
  async function open(pane: SettingsPane) {
    setBusy(pane);
    setError(null);
    setOpened(null);
    try {
      await openSystemSettings(pane);
      if (
        ["inputMonitoring", "accessibility", "terminalAccessibility"].includes(
          pane,
        )
      )
        setOpened({
          pane,
          generation: runtime.generation,
          revision: voice?.permissionRevision,
        });
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="system-panel">
      {!guided && (
        <>
          <div className="page-heading">
            <div>
              <h1>系统与权限</h1>
            </div>
          </div>
          <div className="system-card">
            <div className="section-heading">
              <h2>蓝牙连接</h2>
            </div>
            <button
              className="secondary-button"
              disabled={!desktop || busy !== null}
              onClick={() => void open("bluetooth")}
            >
              {busy === "bluetooth" ? "正在打开…" : platform.bluetoothLabel}
            </button>
          </div>
          <DeviceDiscovery runtime={runtime} />
        </>
      )}
      {platform.systemNotice && (
        <p className="inline-notice">{platform.systemNotice}</p>
      )}
      {platform.inputMonitor && (
        <div className="system-card" role="region" aria-label="输入监控状态">
          <div className="section-heading">
            <h2>输入监控</h2>
            <span
              role="status"
              className={`badge ${input?.permission === "granted" ? "positive" : ""}`}
            >
              {input
                ? (permissionLabels[input.permission] ?? "尚未核对")
                : "状态未知"}
            </span>
          </div>
          {!guided && <InputSettings />}
          {!guided && (
            <h3>
              {!online
                ? "等待 Runtime 连接"
                : input
                  ? (inputStatuses[input.status] ?? "暂不识别此状态")
                  : "当前 Runtime 未提供输入状态"}
            </h3>
          )}
          <InputProgress />
          {!guided &&
          input?.status === "listening" &&
          input.permission === "granted" ? (
            <p>已识别 {input.devices.length} 个输入连接。</p>
          ) : null}
          {(!guided || input?.permission !== "granted") && (
            <button
              className="secondary-button"
              disabled={!desktop || busy !== null || !monitor.canGuide}
              onClick={() => void open("inputMonitoring")}
            >
              {busy === "inputMonitoring"
                ? "正在打开…"
                : input?.permission === "granted"
                  ? "查看输入监控设置"
                  : "拖拽授权输入监控"}
            </button>
          )}
        </div>
      )}
      {platform.inputMonitor && (
        <div className="system-card" role="region" aria-label="辅助功能状态">
          <div className="section-heading">
            <h2>辅助功能 · 语音输入</h2>
            <span
              className={`badge ${accessibility ? "positive" : ""}`}
              role="status"
            >
              {accessibility == null
                ? "状态未知"
                : accessibility
                  ? "已允许"
                  : "未允许"}
            </span>
          </div>
          <p>
            自动填入当前窗口时需要。只复制文字可以跳过。
            {monitor.canGuide &&
              accessibility !== true &&
              "将浮窗中的图标拖入「辅助功能」列表并打开开关，Studio 会自动检测。"}
          </p>
          {(!guided || !accessibility) && (
            <button
              className="secondary-button"
              disabled={!desktop || busy !== null || !monitor.canGuide}
              onClick={() => void open("accessibility")}
            >
              {busy === "accessibility"
                ? "正在打开…"
                : accessibility
                  ? "查看辅助功能设置"
                  : "拖拽授权辅助功能"}
            </button>
          )}
        </div>
      )}
      {guided && (
        <div className="system-card" role="region" aria-label="语音识别权限">
          <div className="section-heading">
            <h2>麦克风与语音识别</h2>
            <span className={speechReady ? "badge positive" : "badge"}>
              {!voice?.available
                ? "等待语音组件"
                : speechReady
                  ? "已允许"
                  : "待授权"}
            </span>
          </div>
          {!speechReady && (
            <>
              <p>使用 Studio 转写时需要。使用系统听写可以跳过。</p>
              <div className="voice-actions">
                {((voice?.microphone !== "denied" &&
                  voice?.speech !== "denied") ||
                  voice?.microphone === "notDetermined" ||
                  voice?.speech === "notDetermined") && (
                  <button
                    disabled={
                      !voice?.available ||
                      !!busy ||
                      monitor.busy ||
                      monitor.occupied
                    }
                    onClick={() => void requestSpeech()}
                  >
                    请求麦克风与语音权限
                  </button>
                )}
                {voice?.microphone === "denied" && (
                  <button
                    disabled={!!busy}
                    onClick={() => void open("microphone")}
                  >
                    麦克风设置
                  </button>
                )}
                {voice?.speech === "denied" && (
                  <button
                    disabled={!!busy}
                    onClick={() => void open("speechRecognition")}
                  >
                    语音识别设置
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {!guided && platform.terminalFocus && (
        <div className="system-card" role="region" aria-label="终端高亮权限">
          <div className="section-heading">
            <h2>终端高亮 · 辅助功能</h2>
            <span
              role="status"
              className={terminal ? "badge positive" : "badge"}
            >
              {terminal == null ? "状态未知" : terminal ? "已允许" : "未允许"}
            </span>
          </div>
          <p>
            仅跟随前台终端时需要。将 Studio
            应用拖入辅助功能列表。语音自动输入使用上方的后台组件。
          </p>
          <button
            className="secondary-button"
            disabled={!desktop || busy !== null}
            onClick={() => void open("terminalAccessibility")}
          >
            {terminal ? "查看终端高亮设置" : "拖拽授权终端高亮"}
          </button>
        </div>
      )}
      {(!guided || (!online && !monitor.restarting)) && <ServicePanel />}
      {(!guided || !granted) &&
      pane &&
      (monitor.canGuide || pane === "terminalAccessibility") ? (
        <p className="inline-notice" role="status" aria-label="权限设置状态">
          {granted
            ? `${pane === "inputMonitoring" ? "输入监控" : pane === "terminalAccessibility" ? "终端高亮" : "辅助功能"}已授权。`
            : "已打开系统设置，等待权限状态更新。"}
        </p>
      ) : null}
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
      {!desktop ? (
        <p className="field-hint">请在桌面应用中打开系统设置。</p>
      ) : null}
    </section>
  );
}
