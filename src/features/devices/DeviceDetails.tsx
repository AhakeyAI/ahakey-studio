import { useState } from "react";
import { describeError, setDeviceConnection } from "../../runtime/client";
import type { ClientView } from "../../runtime/types";
import { ServicePanel } from "../../components/ServicePanel";
import { StudioIcon } from "../../components/StudioIcon";
import { RenameControl, hasControls } from "../settings/DeviceControls";
import { HookDirectory } from "../hooks/ToolConnection";
import { DeviceFacts } from "../system/DeviceFacts";
import { LeverFacts } from "../system/LeverFacts";
import { DevicePicker, DeviceDiscovery } from "../system/DeviceDiscovery";
import { leverLabel, leverPositionLabel, modeNames } from "../workspace/model";
import type { DeviceSelection } from "./useDeviceSelection";

export function DeviceDetails({
  runtime,
  selection,
}: {
  runtime: ClientView;
  selection: DeviceSelection;
}) {
  const {
    devices,
    device,
    selectedId,
    selectDevice,
    online,
    ready,
    busy: running,
  } = selection;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle() {
    if (!device) return;
    setBusy(true);
    setError(null);
    try {
      await setDeviceConnection(
        runtime.generation,
        device.deviceId,
        device.connectionState === "disconnected",
      );
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <DevicePicker
        devices={devices}
        selectedId={selectedId}
        onSelect={selectDevice}
        label="选择键盘"
      />
      <div className="device-summary">
        <StudioIcon name="keyboard" size={22} />
        <strong>{device?.name ?? "未读取设备名"}</strong>
        <span>
          {ready && device?.batteryPercent != null
            ? device.batteryPercent + "%"
            : "电量未读取"}
          <small>{ready ? "已连接" : "未连接"}</small>
        </span>
      </div>
      <div className="directory-heading">
        <h3>蓝牙连接</h3>
        <i className={"status-dot " + (ready ? "green" : "gray")} />
        {ready ? "已连接" : "未连接"}
      </div>
      <DeviceDiscovery runtime={runtime} />
      {device && hasControls({ device, runtime }) && (
        <RenameControl
          key={device.information?.connectionId}
          device={device}
          runtime={runtime}
        />
      )}
      <HookDirectory runtime={runtime} />
      <div className="directory-heading">
        <h3>高级调试工具</h3>
      </div>
      <section className="system-card">
        <div className="section-heading">
          <h2>{device?.name ?? "等待键盘连接"}</h2>
          <span className={`badge ${ready ? "positive" : ""}`}>
            {ready ? "已连接" : "未就绪"}
          </span>
        </div>
        <dl className="device-details">
          <div>
            <dt>电量</dt>
            <dd>
              {ready && device?.batteryPercent != null
                ? `${device.batteryPercent}%`
                : "未知"}
            </dd>
          </div>
          <div>
            <dt>键盘当前模式</dt>
            <dd>
              {ready && device?.workMode != null
                ? `${modeNames[device.workMode] ?? "模式"}，Mode ${device.workMode + 1}`
                : "未知"}
            </dd>
          </div>
          <div>
            <dt>拨杆位置</dt>
            <dd>{leverPositionLabel(ready ? device?.leverPosition : null)}</dd>
          </div>
          <div>
            <dt>当前绑定</dt>
            <dd>
              {leverLabel(
                ready && device?.information?.lever ? device.lever : null,
              )}
            </dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{online ? runtime.inspection?.runtimeVersion : "未连接"}</dd>
          </div>
        </dl>
        <DeviceFacts information={ready ? device?.information : null} />
        {online &&
          device?.manualConnectionRequired &&
          device.connectionState === "disconnected" && (
            <p className="inline-notice" role="status">
              已暂停自动重连。请在系统蓝牙设置中确认键盘已配对，再点“连接设备”。
            </p>
          )}
        {device ? (
          <details className="secondary-details">
            <summary>设备标识</summary>
            <p>{device.deviceId}</p>
          </details>
        ) : null}
        <LeverFacts
          key={`${runtime.generation}:${device?.deviceId}:${device?.information?.connectionId}`}
          device={device}
          runtime={runtime}
        />
        {device ? (
          <button
            className="secondary-button"
            disabled={!online || busy || running}
            onClick={() => void toggle()}
          >
            {busy
              ? "处理中…"
              : device.connectionState === "disconnected"
                ? "连接设备"
                : "断开设备"}
          </button>
        ) : (
          <p>开启键盘与蓝牙，等待连接。</p>
        )}
        {error ? (
          <p className="inline-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
      <ServicePanel />
    </>
  );
}
