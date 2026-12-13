import { useRef, useState } from "react";
import {
  startComponentRead,
  startConfigurationRead,
  describeError,
} from "../runtime/client";
import type {
  ClientView,
  ConfigurationDocument,
  ReadTarget,
} from "../runtime/types";

function name(target?: ReadTarget) {
  return target?.type === "key"
    ? "当前按键"
    : target?.type === "brightness"
      ? "亮度"
      : target?.type === "lights"
        ? "当前模式灯效"
        : "完整配置";
}
function sameTarget(a?: ReadTarget, b?: ReadTarget) {
  if (!a || !b) return !a && !b;
  if (a.type !== b.type) return false;
  if (a.type === "brightness") return true;
  if (a.type === "lights" && b.type === "lights") return a.mode === b.mode;
  return (
    a.type === "key" &&
    b.type === "key" &&
    a.mode === b.mode &&
    a.index === b.index
  );
}
export function ConfigurationReadControl({
  runtime,
  deviceId,
  document,
  disabled,
  onRefresh,
  target,
  readbackMessage = "读回完成，请同步到编辑区。",
}: {
  runtime: ClientView;
  deviceId: string;
  document: ConfigurationDocument | null;
  disabled: boolean;
  onRefresh: () => Promise<void>;
  target?: ReadTarget;
  readbackMessage?: string;
}) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(runtime);
  live.current = runtime;
  const component =
    target &&
    runtime.inspection?.methods.includes("configuration.readComponent")
      ? target
      : undefined;
  const supported =
    !!component ||
    (runtime.inspection?.methods.includes("configuration.read") ?? false);
  const read = document?.read;
  const reading = read?.status === "reading";
  const relevant = !read?.target || sameTarget(read.target, component);
  const failed = relevant && read?.status === "failed";
  async function start() {
    const generation = runtime.generation;
    setStarting(true);
    setError(null);
    try {
      if (component) await startComponentRead(generation, deviceId, component);
      else await startConfigurationRead(generation, deviceId);
      if (
        live.current.generation === generation &&
        live.current.status === "connected"
      )
        await onRefresh();
    } catch (cause) {
      if (live.current.generation === generation)
        setError(describeError(cause));
    } finally {
      setStarting(false);
    }
  }
  const failure =
    read?.errorCode === "UNSUPPORTED_CONFIGURATION" ||
    read?.errorCode === "UNSUPPORTED_CAPABILITY"
      ? `当前设备固件不支持${name(read?.target)}读回。`
      : `设备读取失败（${read?.errorCode ?? "未知原因"}），可以手动重试。`;
  return (
    <div className="configuration-read-control">
      <div>
        <strong>
          {reading
            ? `正在从设备读取，第 ${Math.max(1, read.attempt)} / ${read.maxAttempts} 次`
            : component
              ? `${name(component)}设置`
              : "设备配置"}
        </strong>
        {!document?.readback || reading || readbackMessage ? (
          <p>
            {reading
              ? read?.target
                ? `正在读取${name(read.target)}…`
                : "正在读取四个模式…"
              : document?.readback
                ? readbackMessage
                : `尚未读取${name(component)}。`}
          </p>
        ) : null}
        {!supported ? (
          <p>当前 Runtime 未提供设备读取入口，请更新配套 Runtime。</p>
        ) : null}
        {failed ? <p role="alert">{failure}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
      <button
        className="secondary-button"
        disabled={disabled || starting || reading || !supported}
        onClick={() => void start()}
      >
        {starting || reading
          ? "正在读取设备…"
          : failed
            ? "重试设备读取"
            : component
              ? `从设备读取${name(component)}`
              : "从设备完整读取"}
      </button>
    </div>
  );
}
