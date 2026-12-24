import { platform } from "../../platform";
import { useState } from "react";
import type { ClientView } from "../../runtime/types";
import { DeviceDiscovery } from "../system/DeviceDiscovery";
import { SystemPanel } from "../system/SystemPanel";
import { VoicePanel } from "../voice/VoicePanel";
import { ToolConnection } from "../hooks/ToolConnection";
import { ServicePanel } from "../../components/ServicePanel";

export const SETUP_KEY = "ahakey.studio.setup.v1";
export function needsSetup(): boolean {
  try {
    return localStorage.getItem(SETUP_KEY) !== "seen";
  } catch {
    return true;
  }
}
export function rememberSetup(): void {
  try {
    localStorage.setItem(SETUP_KEY, "seen");
  } catch {
    /* The guide stays available from the toolbar. */
  }
}
export function SetupGuide({
  runtime,
  onClose,
}: {
  runtime: ClientView;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const snapshot = runtime.inspection?.snapshot;
  const connected = runtime.status === "connected";
  const keyboard =
    connected && snapshot?.devices.some((d) => d.connectionState === "ready");
  const input = connected ? snapshot?.input : null;
  const granted = input?.permission === "granted";
  const listening =
    granted &&
    (input?.status === "listening" || input?.status === "deviceUnavailable");
  const detected = listening && !!input?.devices.length;
  const voice =
    connected &&
    (!platform.inputMonitor ||
      (snapshot?.input?.status === "listening" &&
        snapshot.input.permission === "granted" &&
        snapshot.input.devices.some(
          (d) => d.inputDeviceId === snapshot.voice?.preferences.inputDeviceId,
        ))) &&
    snapshot?.voice?.preferences.enabled &&
    snapshot.voice.routeReady !== false;
  function finish() {
    rememberSetup();
    onClose();
  }
  return (
    <div className="setup-guide">
      <nav className="setup-steps" aria-label="设置步骤">
        {[
          "连接键盘",
          platform.voice ? "语音与权限" : "系统与设备",
          "连接开发工具",
          "完成",
        ].map((name, index) => (
          <button
            key={name}
            aria-current={step === index ? "step" : undefined}
            className={step === index ? "primary-button" : "secondary-button"}
            onClick={() => setStep(index)}
          >
            {name}
          </button>
        ))}
      </nav>
      {step === 0 ? (
        <section className="system-card">
          <h3>{keyboard ? "键盘已连接" : "打开 AhaKey 键盘"}</h3>
          {!keyboard ? <p>开启键盘与蓝牙，等待连接。</p> : null}
          {!keyboard && platform.inputMonitor && (
            <DeviceDiscovery runtime={runtime} />
          )}
          <ServicePanel />
        </section>
      ) : null}
      {step === 1 ? (
        <>
          {platform.inputMonitor && (
            <ol className="permission-steps" aria-label="按键语音配置进度">
              {(
                [
                  ["输入监控", granted],
                  ["后台监听", listening],
                  ["检测键盘", detected],
                  ["启用语音键", voice],
                ] as const
              ).map(([label, done], index) => (
                <li key={label} className={done ? "done" : ""}>
                  <span aria-label={done ? "已完成" : "待完成"}>
                    {done ? "✓" : index + 1}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
          )}
          <SystemPanel runtime={runtime} guided={platform.inputMonitor} />
          {platform.inputMonitor && detected && !keyboard && (
            <p className="field-hint">已识别按键输入，等待蓝牙配置连接恢复。</p>
          )}
          {platform.voice &&
            (!platform.inputMonitor || (detected && keyboard)) && (
              <VoicePanel embedded key={runtime.generation} runtime={runtime} />
            )}
        </>
      ) : null}
      {step === 2 ? <ToolConnection runtime={runtime} /> : null}
      {step === 3 ? (
        <section className="system-card">
          <h3>设置进度</h3>
          <ul>
            <li>键盘：{keyboard ? "已连接" : "等待连接"}</li>
            {platform.voice && <li>语音键：{voice ? "已启用" : "尚未启用"}</li>}
          </ul>
          <button className="primary-button" onClick={finish}>
            进入 Studio
          </button>
        </section>
      ) : null}
      <div className="voice-actions">
        {step > 0 ? (
          <button onClick={() => setStep(step - 1)}>上一步</button>
        ) : null}
        {step < 3 ? (
          <button className="primary-button" onClick={() => setStep(step + 1)}>
            下一步
          </button>
        ) : null}
        <button className="text-button" onClick={finish}>
          稍后设置
        </button>
      </div>
    </div>
  );
}
