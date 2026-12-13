import { useEffect, useRef, useState } from "react";
import type {
  ClientView,
  Device,
  Operation,
  VoiceInitializationPreview,
} from "../../runtime/types";
import {
  describeError,
  initializeVoiceRoutes,
  prepareVoiceInitialization,
  readOperation,
  verifyVoiceInitialization,
} from "../../runtime/client";
import { actionLabel } from "../keymap/ActionEditor";
import { modeNames } from "../workspace/KeyboardCanvas";

const messages: Record<string, string> = {
  VOICE_INITIALIZATION_NOT_NEEDED:
    "键盘已有分模式语音记录，请直接读取四模式语音方案。",
  VOICE_RESTORE_UNFINISHED: "键盘有尚未完成的恢复，请完成恢复后再读取。",
  VOICE_RECORD_STATE_UNSAFE: "键盘语音记录状态需要检查，当前无法初始化。",
  VOICE_SOURCE_UNAVAILABLE:
    "部分模式的原有动作尚未完整读到，请检查固件支持后重试。",
  UNSUPPORTED_CAPABILITY:
    "当前固件不支持分模式语音初始化，请使用已有设置或升级固件。",
  VOICE_INITIALIZATION_CHANGED:
    "键盘原有设置已变化，请重新读取并确认四模式方案。",
  VOICE_INITIALIZATION_UNCONFIRMED:
    "初始化结果待核对。请重新连接键盘，再只读核对四个模式。",
  VOICE_INITIALIZATION_MISMATCH:
    "当前四模式记录与本次方案不一致，请重新读取键盘设置。",
  VOICE_BUSY: "请先结束录音并松开语音键。",
  CONNECTION_CHANGED: "键盘连接已变化，请重新读取方案。",
  RUNTIME_RESTARTED: "后台已重启，请只读核对本次初始化结果。",
};
const message = (cause: unknown) =>
  messages[(cause as { code?: string }).code ?? ""] ?? describeError(cause);
const running = (operation?: Operation) =>
  !!operation && ["accepted", "running"].includes(operation.status);

export function VoiceInitializationPanel({
  runtime,
  device,
  busy,
  onBusyChange,
  onRead,
}: {
  runtime: ClientView;
  device: Device;
  busy: boolean;
  onBusyChange: (value: boolean) => void;
  onRead: () => void;
}) {
  const storageKey = `ahakey.voice-initialization.v1.${encodeURIComponent(device.deviceId)}`;
  const [operationId, setOperationId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const [expanded, setExpanded] = useState(false);
  const [response, setResponse] = useState<Operation>();
  const [plan, setPlan] = useState<VoiceInitializationPreview | null>(null);
  const [selected, setSelected] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const live = useRef(runtime),
    alive = useRef(true),
    serial = useRef(0),
    inFlight = useRef(false);
  live.current = runtime;
  const connection = device.information?.connectionId;
  const connected =
    runtime.status === "connected" &&
    device.connectionState === "ready" &&
    !!connection;
  const operations = runtime.inspection?.snapshot.operations ?? [];
  // Runtime's journal restores operations even if the view closed before the reply arrived.
  const journal = operationId
    ? operations.find((op) => op.operationId === operationId)
    : plan
      ? undefined
      : operations.find(
          (op) =>
            op.deviceId === device.deviceId &&
            op.voiceInitialization &&
            op.status !== "completed",
        );
  const operation = journal ?? response;
  const id = operationId ?? operation?.operationId;
  const unresolved =
    !!id &&
    (!operation ||
      running(operation) ||
      (operation.effect === "unknown" && !checked));
  const verified =
    connected &&
    operation?.status === "completed" &&
    operation.effect === "complete" &&
    operation.voiceInitialization?.verifiedConnectionId === connection;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      serial.current++;
      onBusyChange(false);
    };
  }, [onBusyChange]);
  useEffect(() => {
    serial.current++;
    setPlan(null);
    setSelected(false);
    setChecked(false);
    setError(null);
    setNotice(null);
  }, [runtime.generation, connection]);
  function remember(id: string | null) {
    if (id) localStorage.setItem(storageKey, id);
    else localStorage.removeItem(storageKey);
    setOperationId(id);
    setResponse(undefined);
  }
  async function run(kind: "prepare" | "initialize" | "query" | "verify") {
    if (
      busy ||
      !connected ||
      inFlight.current ||
      (kind === "initialize" && (!selected || !plan || unresolved))
    )
      return;
    const generation = runtime.generation,
      epoch = connection,
      ticket = ++serial.current;
    const current = () =>
      alive.current &&
      serial.current === ticket &&
      live.current.generation === generation &&
      live.current.status === "connected" &&
      live.current.inspection?.snapshot.devices.some(
        (d) =>
          d.deviceId === device.deviceId &&
          d.connectionState === "ready" &&
          d.information?.connectionId === epoch,
      );
    inFlight.current = true;
    onBusyChange(true);
    setError(null);
    setNotice(null);
    try {
      if (kind === "prepare") {
        if (unresolved) return;
        setPlan(null);
        setSelected(false);
        onRead();
        const value = await prepareVoiceInitialization(
          generation,
          device.deviceId,
        );
        if (current()) {
          remember(null);
          setChecked(false);
          setPlan(value);
        }
      } else if (kind === "initialize" && plan) {
        if (plan.deviceId !== device.deviceId || plan.connectionId !== epoch) {
          setPlan(null);
          throw { code: "CONNECTION_CHANGED" };
        }
        const nextId = crypto.randomUUID();
        // Persist the identity before dispatch; an uncertain reply can only lead to a read.
        remember(nextId);
        setSelected(false);
        setChecked(false);
        setPlan(null);
        const value = await initializeVoiceRoutes(generation, {
          ...plan,
          operationId: nextId,
          confirmed: true,
        });
        if (current()) setResponse(value);
      } else if (id) {
        const value =
          kind === "verify"
            ? await verifyVoiceInitialization(generation, id, epoch!)
            : await readOperation(generation, id);
        if (current()) {
          setResponse(value);
          if (kind === "verify") setChecked(true);
        }
      }
    } catch (cause) {
      if (current()) {
        const code = (cause as { code?: string }).code;
        if (kind === "query" && code === "OPERATION_NOT_FOUND") {
          remember(null);
          setNotice("后台没有受理该操作，可以重新读取初始化方案。");
        } else {
          setError(message(cause));
          if (kind === "initialize")
            setNotice("请先查询初始化结果，再核对键盘；本次写入不会自动重发。");
        }
      }
    } finally {
      inFlight.current = false;
      if (alive.current) onBusyChange(false);
    }
  }
  return (
    <details
      className="voice-initialization"
      open={expanded || !!id || !!plan}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>分模式语音初始化</summary>
      <p className="field-hint">
        分模式语音记录暂不可用时，先读取并确认四模式方案，再建立语音路由。已有动作会保留。
      </p>
      <button
        className="secondary-button"
        disabled={!connected || busy || unresolved}
        onClick={() => void run("prepare")}
      >
        读取初始化方案
      </button>
      {plan && (
        <>
          <table className="voice-setup-modes">
            <thead>
              <tr>
                <th>模式</th>
                <th>保留的动作</th>
              </tr>
            </thead>
            <tbody>
              {plan.baseline.modes.map((mode) => (
                <tr key={mode.mode}>
                  <td>
                    {modeNames[mode.mode]} · {mode.mode + 1}
                  </td>
                  <td>{actionLabel(mode.action)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="voice-initialization-confirm">
            <input
              type="checkbox"
              checked={selected}
              disabled={busy}
              onChange={(event) => setSelected(event.target.checked)}
            />{" "}
            本次初始化四个模式的语音路由
          </label>
          <p className="field-hint">
            仅建立读到的方案，不同时保存当前按键草稿。
          </p>
          <div className="voice-actions">
            <button
              disabled={!connected || busy || !selected}
              onClick={() => void run("initialize")}
            >
              写入键盘
            </button>
          </div>
        </>
      )}
      {running(operation) && (
        <p role="status">
          正在建立并核对四模式语音记录… {Math.round(operation!.progress * 100)}%
        </p>
      )}
      {verified && (
        <p role="status">
          四模式语音记录已读回确认。请继续读取四模式语音方案并关联输入设备。
        </p>
      )}
      {operation?.status === "completed" && !verified && (
        <p role="status">此前已确认初始化；当前连接需要重新核对。</p>
      )}
      {operation?.status === "failed" && (
        <p role="alert">{message({ code: operation.errorCode })}</p>
      )}
      {id && !running(operation) && (
        <div className="voice-actions">
          <button
            className="secondary-button"
            disabled={!connected || busy}
            onClick={() => void run("query")}
          >
            查询初始化结果
          </button>
          {operation?.voiceInitialization && (
            <button
              className="secondary-button"
              disabled={!connected || busy}
              onClick={() => void run("verify")}
            >
              只读核对四模式
            </button>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
