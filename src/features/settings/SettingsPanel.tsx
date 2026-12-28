import { LightEditor, hasControls } from "./DeviceControls";
import { LightSummary } from "./LightSummary";
import { readComponentForEditing } from "../../runtime/componentRead";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfigurationReadControl } from "../../components/ConfigurationReadControl";
import { Dialog } from "../../components/Dialog";
import {
  describeError,
  editBrightness,
  normalizeError,
  readConfiguration,
} from "../../runtime/client";
import type {
  ClientView,
  ConfigurationDocument,
  Device,
} from "../../runtime/types";
import type { WorkspaceController } from "../workspace/useWorkspace";
import {
  beginBrightness,
  BrightnessBaselineRequired,
  BrightnessChanged,
  editField,
  hasPendingWrites,
  markSettings,
  prepareBrightness,
  readbackBrightness,
  restoreSettings,
  syncSettings,
  validateField,
} from "./model";

export function SettingsPanel({
  device,
  runtime,
  controller,
  selectedMode = 0,
}: {
  device: Device;
  runtime: ClientView;
  controller: WorkspaceController;
  selectedMode?: number;
}) {
  const [document, setDocument] = useState<{
    data: ConfigurationDocument;
    generation: number;
    epoch: string;
  } | null>(null);
  const [editing, setEditing] = useState(false),
    [loading, setLoading] = useState(false),
    [preparing, setPreparing] = useState(false),
    [error, setError] = useState<string | null>(null),
    [active, setActive] = useState<string | null>(null),
    [review, setReview] = useState<{
      current?: number;
      legacy?: boolean;
    } | null>(null);
  const live = useRef(runtime),
    alive = useRef(true),
    version = useRef(0);
  live.current = runtime;
  const connection = device.information?.connectionId;
  const epoch = runtime.configurationEpochs[device.deviceId] ?? "0";
  const ready =
    runtime.status === "connected" && device.connectionState === "ready";
  const running = runtime.inspection?.snapshot.operations.some(
    (op) =>
      op.deviceId === device.deviceId &&
      ["accepted", "running"].includes(op.status),
  );
  const locked =
    !!running ||
    preparing ||
    hasPendingWrites(controller.workspace, device.deviceId);
  const supportsWrite = runtime.inspection?.methods.includes("brightness.edit");
  const readingDevice = document?.data.read?.status === "reading";
  const current =
    ready &&
    document?.generation === runtime.generation &&
    document.epoch === epoch &&
    !readingDevice
      ? document.data
      : null;
  const lights = current?.readback?.modes.find(
    (item) => item.mode === selectedMode,
  )?.lights;
  const observed = current ? readbackBrightness(current) : null;
  const draft = controller.workspace.settingsDrafts[device.deviceId];
  const field = draft?.fields.brightness;
  const task = controller.workspace.settingsTasks.find(
    (t) => t.request.operationId === active,
  );
  const outcome = task?.reconciled ? task : null;
  const conflict = review?.current ?? outcome?.conflict?.current;
  const validation = field?.dirty
    ? validateField("brightness", field.value)
    : null;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      version.current++;
    };
  }, []);
  useEffect(() => {
    version.current++;
    setEditing(false);
    setReview(null);
    setActive(null);
    setError(null);
  }, [connection, runtime.generation]);
  function sameSession(
    generation: number,
    expectedConnection: string | undefined,
  ) {
    return (
      alive.current &&
      live.current.status === "connected" &&
      live.current.generation === generation &&
      live.current.inspection?.snapshot.devices.some(
        (d) =>
          d.deviceId === device.deviceId &&
          d.connectionState === "ready" &&
          d.information?.connectionId === expectedConnection,
      )
    );
  }
  const read = useCallback(async () => {
    const generation = live.current.generation,
      request = ++version.current;
    const expectedConnection = live.current.inspection?.snapshot.devices.find(
      (d) => d.deviceId === device.deviceId,
    )?.information?.connectionId;
    const readEpoch = live.current.configurationEpochs[device.deviceId] ?? "0";
    if (live.current.status !== "connected") return;
    setLoading(true);
    setError(null);
    try {
      const data = await readConfiguration(generation, device.deviceId);
      if (
        request !== version.current ||
        !sameSession(generation, expectedConnection)
      )
        return;
      if (data.deviceId !== device.deviceId)
        throw new Error("返回的设置与所选设备不一致。");
      setDocument({ data, generation, epoch: readEpoch });
    } catch (cause) {
      if (request === version.current && alive.current)
        setError(describeError(cause));
    } finally {
      if (request === version.current && alive.current) setLoading(false);
    }
  }, [device.deviceId]);
  useEffect(() => {
    if (runtime.status === "connected" && !running) void read();
    return () => {
      version.current++;
    };
  }, [runtime.status, runtime.generation, connection, epoch, running, read]);
  function update(fn: Parameters<WorkspaceController["commit"]>[0]) {
    try {
      controller.commit(fn);
      setError(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  async function begin() {
    if (locked || loading || !supportsWrite || (!current && !field?.dirty))
      return;
    const generation = runtime.generation,
      expectedConnection = connection;
    try {
      let observed = current;
      if (
        ready &&
        runtime.inspection?.methods.includes("configuration.readComponent")
      ) {
        setPreparing(true);
        setError(null);
        observed = await readComponentForEditing(
          generation,
          device.deviceId,
          { type: "brightness" },
          () => !!sameSession(generation, expectedConnection),
        );
        if (!sameSession(generation, expectedConnection)) return;
        setDocument({
          data: observed,
          generation,
          epoch: live.current.configurationEpochs[device.deviceId] ?? "0",
        });
      }
      if (observed) controller.commit((w) => beginBrightness(w, observed));
      setEditing(true);
      setActive(null);
      setError(null);
    } catch (cause) {
      if (alive.current && live.current.generation === generation)
        setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "e" &&
        !documentHasDialog()
      ) {
        event.preventDefault();
        if (!editing) begin();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  async function save(accepted?: {
    current?: number;
    legacyConfirmed?: boolean;
  }) {
    const generation = runtime.generation,
      expectedConnection = connection;
    setPreparing(true);
    setError(null);
    setReview(null);
    setActive(null);
    try {
      const data = await readConfiguration(generation, device.deviceId);
      if (
        !sameSession(generation, expectedConnection) ||
        data.deviceId !== device.deviceId
      )
        throw new Error("连接已变化，请重新核对亮度。");
      const prepared = prepareBrightness(
        controller.current.current,
        data,
        crypto.randomUUID(),
        new Date().toISOString(),
        accepted,
      );
      controller.commit((w) => ({
        ...w,
        settingsTasks: [prepared, ...w.settingsTasks],
      }));
      setActive(prepared.request.operationId);
      try {
        const result = await editBrightness(generation, prepared.request);
        controller.commit((w) =>
          markSettings(w, prepared.request.operationId, result.status),
        );
        await controller.queryTask(prepared.request.operationId);
      } catch (cause) {
        const problem = normalizeError(cause);
        controller.commit((w) =>
          markSettings(
            w,
            prepared.request.operationId,
            problem.outcomeUnknown ? "uncertain" : "rejected",
            problem.message,
          ),
        );
        if (alive.current) setError(problem.message);
      }
    } catch (cause) {
      if (!alive.current) return;
      if (cause instanceof BrightnessChanged)
        setReview({ current: cause.current });
      else if (
        cause instanceof BrightnessBaselineRequired &&
        ((device.information?.capabilities.fields?.brightness ??
          device.information?.capabilities.configurationReadback) ===
          "unsupported" ||
          ((!current?.read?.target ||
            current.read.target.type === "brightness") &&
            current?.read?.errorCode === "UNSUPPORTED_CONFIGURATION"))
      )
        setReview({ legacy: true });
      else setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }
  function adopt(value: number) {
    const data: ConfigurationDocument = {
      deviceId: device.deviceId,
      baseToken: "",
      configuration: null,
      readback: { device: { brightnessPercent: value }, modes: [] },
    };
    update((w) =>
      syncSettings(w, data, new Date().toISOString(), ["brightness"]),
    );
    setReview(null);
    setActive(null);
  }
  return (
    <section className="settings-panel brightness-panel">
      <div className="section-heading">
        <span className="badge">{editing ? "编辑中" : "查看"}</span>
      </div>
      {!editing &&
        (hasControls({ device, runtime }) ? (
          <LightEditor
            key={runtime.generation + ":" + device.information?.connectionId}
            device={device}
            runtime={runtime}
            lights={lights}
            mode={selectedMode}
            brightness={observed}
          />
        ) : (
          <LightSummary lights={lights} />
        ))}
      <ConfigurationReadControl
        target={{ type: "brightness" }}
        runtime={runtime}
        deviceId={device.deviceId}
        document={
          document?.generation === runtime.generation ? document.data : null
        }
        disabled={!ready || loading || locked}
        onRefresh={read}
        readbackMessage="当前值已更新；本地草稿保持不变。"
      />
      <article className="system-card brightness-card">
        {editing ? (
          <label className="field-label">
            全局亮度
            <input
              type="number"
              aria-label="全局亮度"
              min={1}
              max={100}
              step={1}
              value={field?.value ?? ""}
              disabled={locked}
              aria-invalid={!!validation}
              onChange={(event) =>
                update((w) =>
                  editField(
                    w,
                    device.deviceId,
                    "brightness",
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                  ),
                )
              }
            />
          </label>
        ) : (
          <p>
            设备当前亮度：
            <strong>{observed === null ? "未读取" : `${observed}%`}</strong>
          </p>
        )}
        <p className="field-hint">
          {loading || readingDevice
            ? "设置读取中…"
            : observed === null
              ? "尚未读回当前亮度。"
              : `已读取当前设置：${observed}%`}
        </p>
        <button
          className="text-button"
          disabled={!ready || loading || locked}
          onClick={() => void read()}
        >
          刷新已知设置
        </button>
      </article>
      {field?.dirty ? (
        <p className="inline-notice">
          有本地未写入修改{editing ? "。" : "，点击“修改”继续编辑。"}
        </p>
      ) : null}
      {!supportsWrite && runtime.status === "connected" ? (
        <p className="inline-notice">请更新配套 Runtime 后编辑亮度。</p>
      ) : null}
      {validation ? (
        <p className="inline-error" role="alert">
          {validation}
        </p>
      ) : null}
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
      {editing ? (
        <>
          {draft?.history.length ? (
            <button
              className="text-button"
              disabled={locked}
              onClick={() =>
                update((w) =>
                  restoreSettings(w, device.deviceId, ["brightness"]),
                )
              }
            >
              恢复上次同步前的设置草稿
            </button>
          ) : null}
          <div className="key-editor-footer">
            <button
              className="secondary-button"
              disabled={locked}
              onClick={() => setEditing(false)}
            >
              返回
            </button>
            <button
              className="primary-button"
              disabled={
                !ready ||
                locked ||
                loading ||
                readingDevice ||
                !!validation ||
                !field?.dirty ||
                !supportsWrite ||
                !!controller.storageError
              }
              onClick={() => void save()}
            >
              {preparing ? "核对中…" : "写入键盘"}
            </button>
          </div>
        </>
      ) : (
        <button
          className="primary-button"
          disabled={
            locked || loading || !supportsWrite || (!current && !field?.dirty)
          }
          onClick={begin}
        >
          修改
        </button>
      )}
      {conflict !== undefined ? (
        <Dialog
          title="键盘亮度已变化"
          onClose={() => {
            setReview(null);
            setActive(null);
          }}
          initialFocus="action"
          actions={
            <>
              <button
                className="secondary-button"
                onClick={() => {
                  setReview(null);
                  setActive(null);
                }}
              >
                取消
              </button>
              <button
                className="secondary-button"
                onClick={() => adopt(conflict)}
              >
                采用这次读回值
              </button>
              <button
                className="primary-button"
                onClick={() => void save({ current: conflict })}
              >
                确认覆盖这次读回值
              </button>
            </>
          }
        >
          <p>键盘当前：{conflict}%</p>
          <p>本地修改：{field?.value}%</p>
          <p>确认后会再次核对键盘亮度。</p>
        </Dialog>
      ) : review?.legacy ? (
        <Dialog
          title="旧固件无法读回亮度"
          onClose={() => setReview(null)}
          actions={
            <>
              <button
                className="secondary-button"
                onClick={() => setReview(null)}
              >
                取消
              </button>
              <button
                className="primary-button"
                onClick={() => void save({ legacyConfirmed: true })}
              >
                确认覆盖亮度
              </button>
            </>
          }
        >
          <p>仅写入亮度 {field?.value}%。收到应答后仍保留草稿，供后续核对。</p>
        </Dialog>
      ) : outcome ? (
        <Dialog
          title={
            outcome.verification === "verified"
              ? "亮度已写入并读回确认"
              : outcome.verification === "acknowledged"
                ? "键盘已应答，亮度尚未读回确认"
                : "亮度尚未写入完成"
          }
          onClose={() => setActive(null)}
          actions={
            <>
              <button
                className="secondary-button"
                onClick={() => {
                  setActive(null);
                  setEditing(true);
                }}
              >
                继续编辑
              </button>
              <button
                className="primary-button"
                onClick={() => {
                  setActive(null);
                  setEditing(false);
                }}
              >
                完成编辑
              </button>
            </>
          }
        >
          <p>
            {outcome.verification === "verified"
              ? `已确认亮度 ${outcome.request.brightnessPercent}%。`
              : "草稿已保留，可重新读取键盘后核对。"}
          </p>
          {outcome.message ? <p>{outcome.message}</p> : null}
        </Dialog>
      ) : null}
    </section>
  );
}
function documentHasDialog() {
  return !!window.document.querySelector('[role="dialog"]');
}
