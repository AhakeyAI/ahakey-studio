import { useRef, useState } from "react";
import { describeError, scanDevices } from "../../runtime/client";
import type { ClientView, Device } from "../../runtime/types";

export function DevicePicker({
  devices,
  selectedId,
  onSelect,
  label = "目标设备",
}: {
  devices: Device[];
  selectedId: string;
  onSelect: (id: string) => void;
  label?: string;
}) {
  const missing =
    !!selectedId && !devices.some((d) => d.deviceId === selectedId);
  if (devices.length < 2 && !missing) return null;
  return (
    <label className="device-picker">
      {label}
      <select
        value={selectedId}
        onChange={(event) => onSelect(event.target.value)}
      >
        {missing ? (
          <option value={selectedId} disabled>
            上次选择的键盘（暂未发现）
          </option>
        ) : null}
        {!selectedId ? (
          <option value="" disabled>
            选择键盘
          </option>
        ) : null}
        {devices.map((device) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.name}
            {devices.some(
              (other) =>
                other.deviceId !== device.deviceId &&
                other.name === device.name,
            )
              ? ` · ${device.deviceId.slice(-8)}`
              : ""}{" "}
            ·{" "}
            {device.connectionState === "ready"
              ? "已连接"
              : device.connectionState === "connecting"
                ? "连接中"
                : "未连接"}
          </option>
        ))}
      </select>
    </label>
  );
}
export function DeviceDiscovery({ runtime }: { runtime: ClientView }) {
  const [pending, setPending] = useState<{ generation: number } | null>(null);
  const [failure, setFailure] = useState<{
    generation: number;
    message: string;
  } | null>(null);
  const live = useRef(runtime);
  live.current = runtime;
  const online = runtime.status === "connected";
  const scan = online ? runtime.inspection?.snapshot.discovery : null;
  const busy = online && pending?.generation === runtime.generation;
  const error =
    online && failure?.generation === runtime.generation
      ? failure.message
      : null;
  const supported =
    runtime.inspection?.methods.includes("device.scan") &&
    scan?.status !== "inactive";
  async function search() {
    const generation = runtime.generation;
    const request = { generation };
    setPending(request);
    setFailure(null);
    try {
      await scanDevices(generation);
    } catch (cause) {
      if (live.current.generation === generation)
        setFailure({ generation, message: describeError(cause) });
    } finally {
      setPending((current) => (current === request ? null : current));
    }
  }
  return (
    <section className="system-card" aria-label="键盘搜索">
      <div className="section-heading">
        <h2>搜索键盘</h2>
      </div>
      <p role="status" aria-label="键盘搜索状态">
        {!online
          ? "等待后台连接。"
          : !scan
            ? "当前后台未提供搜索状态。"
            : scan.status === "scanning"
              ? "正在搜索附近的 AhaKey…"
              : scan.status === "error"
                ? scan.errorCode === "BLUETOOTH_SCAN_TIMEOUT"
                  ? "本次搜索超时，后台会继续尝试。"
                  : "蓝牙暂不可用，请检查蓝牙开关与权限。"
                : scan.status === "inactive"
                  ? "当前运行模式未启用蓝牙搜索。"
                  : "后台持续搜索，新键盘会自动加入设备列表。"}
      </p>
      {scan?.selectedDeviceId ? (
        <p className="field-hint">当前后台限定连接指定键盘。</p>
      ) : null}
      {scan?.lastScanAtMs ? (
        <p className="field-hint">
          上次搜索：
          {new Date(scan.lastScanAtMs).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })}
        </p>
      ) : null}
      <button
        className="secondary-button"
        disabled={!online || !supported || busy || scan?.status === "scanning"}
        onClick={() => void search()}
      >
        {busy || scan?.status === "scanning" ? "正在搜索…" : "重新搜索键盘"}
      </button>
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
