import { useEffect, useRef, useState } from "react";
import { describeError, readLever } from "../../runtime/client";
import type { ClientView, Device, LeverBindings } from "../../runtime/types";
import { leverLabel, leverPositionLabel } from "../workspace/KeyboardCanvas";

function bindingLabel(position: LeverBindings["positions"][number]) {
  if (position.bindType === 3) {
    return position.action[0] === 0x73
      ? "快捷键"
      : position.action[0] === 0x74
        ? "宏"
        : "未识别动作";
  }
  return leverLabel(["automatic", "manual", "disabled"][position.bindType]);
}
export function LeverFacts({
  device,
  runtime,
}: {
  device?: Device;
  runtime: ClientView;
}) {
  const ready =
    runtime.status === "connected" && device?.connectionState === "ready";
  const bindings = ready ? device?.information?.lever : null;
  const supported = runtime.inspection?.methods.includes("lever.get");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(0);
  useEffect(() => {
    current.current++;
    setBusy(false);
    setError(null);
    return () => {
      current.current++;
    };
  }, [ready]);
  async function refresh() {
    if (!device || !ready) return;
    const request = ++current.current;
    setBusy(true);
    setError(null);
    try {
      await readLever(runtime.generation, device.deviceId);
    } catch (cause) {
      if (request === current.current) setError(describeError(cause));
    } finally {
      if (request === current.current) setBusy(false);
    }
  }
  return (
    <details className="secondary-details">
      <summary>拨杆两档绑定</summary>
      {bindings ? (
        <>
          <dl className="device-details" aria-label="拨杆绑定">
            {bindings.positions.map((position, index) => (
              <div key={index}>
                <dt>{leverPositionLabel(index)}</dt>
                <dd>{bindingLabel(position)}</dd>
              </div>
            ))}
          </dl>
          <p className="field-hint">
            {bindings.source === "legacy"
              ? "已确认旧协议：上档自动批准，下档手动批准。"
              : "按当前档位实际绑定执行；每次自动批准前都会重新核对。"}
          </p>
        </>
      ) : (
        <p className="field-hint">
          尚未读取两档绑定。物理位置与绑定动作分别显示。
        </p>
      )}
      <button
        className="secondary-button"
        disabled={!ready || !supported || busy}
        onClick={() => void refresh()}
      >
        {busy ? "读取中…" : "读取拨杆绑定"}
      </button>
      {ready && !supported ? (
        <p className="field-hint">当前后台版本尚未提供拨杆绑定读取。</p>
      ) : null}
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
    </details>
  );
}
