import { useEffect, useState } from "react";
import type { DeviceInformation } from "../../runtime/types";

const observations = {
  supported: "本次查询已确认",
  unsupported: "未提供支持",
  unknown: "未核对",
};
export function DeviceFacts({
  information,
}: {
  information?: DeviceInformation | null;
}) {
  const [, refresh] = useState(0);
  const sampledAt = information?.signal?.observedAtMs;
  useEffect(() => {
    if (sampledAt == null) return;
    const timer = window.setTimeout(
      () => refresh((n) => n + 1),
      Math.max(0, sampledAt + 10_001 - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [sampledAt]);
  const firmware = information?.firmware;
  const signal = information?.signal;
  const fresh =
    signal &&
    Date.now() >= signal.observedAtMs &&
    Date.now() - signal.observedAtMs <= 10_000;
  const identityMessage =
    firmware?.status === "legacy"
      ? "旧协议未提供标识"
      : firmware?.status === "invalid"
        ? "未读到有效标识"
        : "未读取";
  return (
    <>
      <dl className="device-details" aria-label="固件与连接信息">
        <div>
          <dt>硬件版本</dt>
          <dd>{firmware?.hardwareRevision ?? "未读取"}</dd>
        </div>
        <div>
          <dt>固件版本</dt>
          <dd>
            {firmware?.version ?? firmware?.catalogKey ?? identityMessage}
          </dd>
        </div>
        <div>
          <dt>完整固件标识</dt>
          <dd>{firmware?.catalogKey ?? identityMessage}</dd>
        </div>
        <div>
          <dt>蓝牙信号</dt>
          <dd title={fresh ? "当前连接的 RSSI 测量值" : undefined}>
            {fresh ? `${signal.dbm} dBm` : "未读取"}
          </dd>
        </div>
      </dl>
      <details className="secondary-details">
        <summary>功能支持情况</summary>
        <dl className="device-details" aria-label="本次连接的功能查询">
          <div>
            <dt>配置读回</dt>
            <dd>
              {observations[
                information?.capabilities.configurationReadback ?? "unknown"
              ] ?? "未核对"}
            </dd>
          </div>
          <div>
            <dt>Voice 自定义路由</dt>
            <dd>
              {observations[information?.capabilities.k1Routes ?? "unknown"] ??
                "未核对"}
            </dd>
          </div>
          <div>
            <dt>屏幕资源查询</dt>
            <dd>
              {observations[
                information?.capabilities.oledResources ?? "unknown"
              ] ?? "未核对"}
            </dd>
          </div>
        </dl>
        <p className="field-hint">
          支持情况来自本次连接的查询；未核对的功能会在使用时检查。
        </p>
      </details>
    </>
  );
}
