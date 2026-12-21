import { platform } from "../../platform";
import { LightSummary } from "../settings/LightSummary";
import { useRef, useState } from "react";
import { StudioIcon } from "../../components/StudioIcon";
import { ahaTypeRequest, describeError } from "../../runtime/client";
import type { ClientView, Device } from "../../runtime/types";
import {
  artwork,
  leverPositionLabel,
  modeNames,
  type CanvasPart,
} from "./KeyboardCanvas";

export function AhaTypeControl({
  runtime,
  open,
  onError,
}: {
  runtime: ClientView;
  open: () => void;
  onError: (problem: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const view = runtime.inspection?.snapshot.ahatype;
  const available =
    runtime.status === "connected" &&
    runtime.inspection?.methods.includes("ahatype.control");
  const enabled = available && !!view?.enabled;
  async function toggle() {
    if (!view || (!view.loggedIn && !enabled)) return open();
    setBusy(true);
    onError(null);
    try {
      await ahaTypeRequest(runtime.generation, {
        action: "setEnabled",
        enabled: !enabled,
      });
    } catch (e) {
      onError(describeError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="type-control">
      <button className="toolbar-service" onClick={open}>
        <i className={"status-dot " + (enabled ? "green" : "gray")} />
        <span>
          <strong>AhaType {enabled ? "开启" : "关闭"}</strong>
          <small>
            {enabled
              ? "云端整理已启用"
              : runtime.inspection?.snapshot.voice?.preferences.autoInsert
                ? "语音结果直接粘贴"
                : "语音输入设置"}
          </small>
        </span>
      </button>
      <button
        className="type-switch"
        role="switch"
        aria-label="AhaType 快捷开关"
        aria-checked={!!enabled}
        disabled={!available || busy || view?.busy}
        onClick={toggle}
      />
    </div>
  );
}

export function SupportButton({ open }: { open: () => void }) {
  const origin = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [position, move] = useState<{ left: string; top: string }>();
  return (
    <button
      className="support-button"
      aria-label="联系支持"
      title="联系支持 · 拖动调整位置"
      style={position}
      onPointerDown={(e) => {
        origin.current = { x: e.clientX, y: e.clientY, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const start = origin.current;
        if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        if (
          !start.moved &&
          Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5
        )
          return;
        start.moved = true;
        move({
          left: "clamp(8px," + (e.clientX - 21) + "px,100vw - 50px)",
          top: "clamp(36px," + (e.clientY - 21) + "px,100dvh - 90px)",
        });
      }}
      onClick={(e) => {
        if (!e.detail || !origin.current?.moved) open();
        origin.current = null;
      }}
    >
      <StudioIcon name="headset" size={20} />
    </button>
  );
}

export function VoiceBridge({ runtime }: { runtime: ClientView }) {
  const voice = runtime.inspection?.snapshot.voice;
  const live =
    runtime.status === "connected" &&
    voice?.available &&
    (!platform.localWhisper ||
      (voice.speech === "granted" && voice.microphone === "granted"));
  return (
    <>
      <dt>语音桥</dt>
      <dd>
        <i className={"status-dot " + (live ? "green" : "gray")} />
        {live ? "运行中" : "未就绪"}
      </dd>
    </>
  );
}

export function InspectorPreview({
  part,
  mode,
  selectedKey,
  caption,
  runtime,
  device,
}: {
  part: CanvasPart;
  mode: number;
  selectedKey: number;
  caption: string;
  runtime: ClientView;
  device?: Device;
}) {
  const current =
    runtime.status === "connected" && device?.connectionState === "ready"
      ? device.workMode
      : null;
  if (part === "settings")
    return (
      <>
        <LightSummary />
        <button className="primary-button edit-button" disabled>
          <StudioIcon name="pen" size={13} />
          修改
        </button>
      </>
    );
  return (
    <>
      {part === "oled" && (
        <div className="lcd-samples">
          {["进行中", "等待处理", "已完成"].map((label, i) => (
            <div key={label}>
              <span>
                {i === 2 && artwork[mode] ? (
                  <img src={artwork[mode]} alt="模式默认预览" />
                ) : (
                  "—"
                )}
              </span>
              {label}
            </div>
          ))}
        </div>
      )}
      <dl className="key-value-summary">
        {part === "keymap" ? (
          <>
            <dt>{selectedKey === 0 ? "输入方式" : "按键动作"}</dt>
            <dd>尚未读取当前设置</dd>
            {platform.voice && selectedKey === 0 && (
              <VoiceBridge runtime={runtime} />
            )}
            <dt>按键描述</dt>
            <dd>{caption}</dd>
          </>
        ) : part === "lever" ? (
          <>
            <dt>当前档位</dt>
            <dd>{leverPositionLabel(null)}</dd>
            <dt>上档</dt>
            <dd>未核对绑定</dd>
            <dt>下档</dt>
            <dd>未核对绑定</dd>
          </>
        ) : part === "mode" ? (
          <>
            <dt>当前模式</dt>
            <dd>
              {current == null ? "未读取" : (modeNames[current] ?? "未知")}
            </dd>
            <dt>编辑模式</dt>
            <dd>Mode {mode + 1}</dd>
            <dt>待机时间</dt>
            <dd>未读取</dd>
          </>
        ) : (
          <>
            <dt>显示模式</dt>
            <dd>未读取</dd>
            <dt>屏幕尺寸</dt>
            <dd>160 × 80</dd>
          </>
        )}
        <dd className="summary-note">
          {part === "mode"
            ? "短按 Mode 切换键盘模式。当前 Runtime 尚不支持调整待机时间。"
            : part === "oled"
              ? "仅预览默认画面，连接键盘后可读取设备设置。"
              : "尚未读取当前设置"}
        </dd>
      </dl>
      {part !== "mode" && (
        <button className="primary-button edit-button" disabled>
          <StudioIcon name="pen" size={13} />
          修改
        </button>
      )}
    </>
  );
}
