import { platform } from "../../platform";
import { VoiceBridge } from "../workspace/StudioControls";
import { StudioIcon } from "../../components/StudioIcon";
import { DeferredTranscripts } from "../voice/DeferredTranscripts";
import { readComponentForEditing } from "../../runtime/componentRead";
import { ConfigurationReadControl } from "../../components/ConfigurationReadControl";
import { hasPendingWrites } from "../settings/model";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyKeymap,
  describeError,
  normalizeError,
  readConfiguration,
} from "../../runtime/client";
import type {
  ClientView,
  ConfigurationDocument,
  Device,
  KeyValue,
  AppliedVoiceRoute,
  VoiceRouteSettings,
} from "../../runtime/types";
import { Dialog } from "../../components/Dialog";
import { ActionEditor, actionLabel } from "./ActionEditor";
import { openAhaType } from "../ahatype/model";
import { VoicePresetEditor, voicePresetName } from "./VoicePresetEditor";
import {
  adoptKey,
  editAction,
  editVoicePreset,
  reviewVoiceBaseline,
  editDescription,
  keyId,
  markTask,
  observedAction,
  observedKey,
  prepareTask,
  retainTask,
  restoreDraft,
  roleNames,
  refreshDevice,
  KeyConflictError,
  KeyBaselineRequired,
} from "./model";
import type { WorkspaceController } from "../workspace/useWorkspace";

export function KeymapPanel({
  device,
  runtime,
  controller,
  selection = { mode: 0, key: 0 },
}: {
  device: Device;
  runtime: ClientView;
  controller: WorkspaceController;
  selection?: { mode: number; key: number };
}) {
  const { mode, key: selected } = selection;
  const hostBaseline = useRef<AppliedVoiceRoute | null>(null);
  const voice = runtime.inspection?.snapshot.voice;
  const appliedVoice = voice?.routes?.[device.deviceId]?.[mode] ?? null;
  const supportsVoiceRoutes =
    platform.voice &&
    selected === 0 &&
    !!runtime.inspection?.methods.includes("voice.routes");
  const [document, setDocument] = useState<ConfigurationDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [review, setReview] = useState<KeyValue | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const requestId = useRef(0);
  const alive = useRef(true);
  const live = useRef(runtime);
  live.current = runtime;
  const { commit } = controller;
  const epoch = runtime.configurationEpochs[device.deviceId] ?? "0";
  const online = runtime.status === "connected";
  const ready = online && device.connectionState === "ready";
  const reading = document?.read?.status === "reading";
  const running = (runtime.inspection?.snapshot.operations ?? []).some(
    (op) =>
      op.deviceId === device.deviceId &&
      ["accepted", "running"].includes(op.status),
  );
  const unsettled = hasPendingWrites(controller.workspace, device.deviceId);
  const draft =
    controller.workspace.devices[device.deviceId]?.keys[keyId(mode, selected)];
  const supportsWrite =
    runtime.inspection?.methods.includes("keymap.edit") ?? false;
  const activeTask = controller.workspace.tasks.find(
    (task) => task.request.operationId === activeTaskId,
  );
  const outcome = activeTask?.reconciled ? activeTask : null;
  const conflict = review ?? outcome?.conflict?.current ?? null;
  const locked = running || unsettled || preparing;
  const current =
    document && ready && !reading
      ? observedKey(document, mode, selected)
      : null;
  const known = document
    ? Array.from({ length: 16 }, (_, i) =>
        observedAction(document, Math.floor(i / 4), i % 4),
      ).filter(Boolean).length
    : 0;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      requestId.current++;
    };
  }, []);
  const read = useCallback(async () => {
    if (live.current.status !== "connected") return;
    const id = ++requestId.current,
      generation = live.current.generation;
    const startEpoch = live.current.configurationEpochs[device.deviceId] ?? "0";
    setLoading(true);
    try {
      const result = await readConfiguration(generation, device.deviceId);
      if (
        !alive.current ||
        id !== requestId.current ||
        generation !== live.current.generation ||
        live.current.status !== "connected" ||
        startEpoch !==
          (live.current.configurationEpochs[device.deviceId] ?? "0")
      )
        return;
      if (result.deviceId !== device.deviceId)
        throw new Error("返回的配置与所选设备不一致。");
      setDocument(result);
      commit((state) =>
        refreshDevice(
          state,
          result,
          new Date().toISOString(),
          editingRef.current ? keyId(mode, selected) : undefined,
        ),
      );
    } catch (cause) {
      if (alive.current && id === requestId.current)
        setError(describeError(cause));
    } finally {
      if (alive.current && id === requestId.current) setLoading(false);
    }
  }, [device.deviceId, mode, selected, commit]);
  useEffect(() => {
    if (online && !running) void read();
    else setLoading(false);
    return () => {
      requestId.current++;
    };
  }, [online, ready, running, runtime.generation, epoch, read]);
  const begin = useCallback(async () => {
    if (locked || loading || reading) return;
    const generation = runtime.generation;
    const connection = device.information?.connectionId;
    const current = () =>
      alive.current &&
      live.current.generation === generation &&
      live.current.status === "connected" &&
      live.current.inspection?.snapshot.devices.some(
        (d) =>
          d.deviceId === device.deviceId &&
          d.connectionState === "ready" &&
          d.information?.connectionId === connection,
      ) === true;
    try {
      let observed = document;
      if (
        ready &&
        runtime.inspection?.methods.includes("configuration.readComponent")
      ) {
        setPreparing(true);
        setError(null);
        observed = await readComponentForEditing(
          generation,
          device.deviceId,
          { type: "key", mode, index: selected },
          current,
        );
        if (!current()) return;
        setDocument(observed);
      }
      if (observed)
        commit((state) =>
          refreshDevice(state, observed, new Date().toISOString()),
        );
      hostBaseline.current = structuredClone(appliedVoice);
      setEditing(true);
    } catch (cause) {
      if (alive.current && live.current.generation === generation)
        setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }, [
    locked,
    loading,
    reading,
    document,
    commit,
    ready,
    runtime.generation,
    runtime.inspection?.methods,
    device.deviceId,
    appliedVoice,
    device.information?.connectionId,
    mode,
    selected,
  ]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "e" &&
        !window.document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        begin();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [begin]);
  function edit(update: Parameters<WorkspaceController["commit"]>[0]) {
    try {
      commit(update);
      setError(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  async function save(confirmation?: {
    current?: KeyValue;
    legacyConfirmed?: boolean;
  }) {
    if (locked || !ready || !supportsWrite) return;
    if (
      platform.voice &&
      selected === 0 &&
      voiceSettings.preset === "appTranscription" &&
      (voiceSettings.policy.shortPressAhaType ||
        voiceSettings.policy.longPressAhaType)
    ) {
      const account = runtime.inspection?.snapshot.ahatype;
      if (!account?.enabled || !account.loggedIn) {
        setError("请登录并开启 AhaType，当前语音草稿已保留。");
        openAhaType();
        return;
      }
    }
    const snapshot = structuredClone(controller.current.current);
    const generation = runtime.generation;
    setPreparing(true);
    setError(null);
    setReview(null);
    setLegacy(false);
    setActiveTaskId(null);
    try {
      const document = await readConfiguration(generation, device.deviceId);
      if (!alive.current) return;
      if (
        generation !== live.current.generation ||
        live.current.status !== "connected" ||
        document.deviceId !== device.deviceId
      )
        throw new Error("连接已变化，请重新核对后写入。");
      const task = prepareTask(
        snapshot,
        document,
        mode,
        crypto.randomUUID(),
        new Date().toISOString(),
        selected,
        confirmation,
      );
      commit((state) => retainTask(state, task));
      setActiveTaskId(task.request.operationId);
      try {
        const result = await applyKeymap(generation, task.request);
        commit((state) =>
          markTask(state, task.request.operationId, result.status),
        );
        await controller.queryTask(task.request.operationId);
      } catch (cause) {
        const problem = normalizeError(cause);
        commit((state) =>
          markTask(
            state,
            task.request.operationId,
            problem.outcomeUnknown ? "uncertain" : "rejected",
            problem.message,
          ),
        );
        throw cause;
      }
    } catch (cause) {
      if (!alive.current) return;
      if (cause instanceof KeyConflictError) setReview(cause.current);
      else if (cause instanceof KeyBaselineRequired) setLegacy(true);
      else setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }
  function closeResult() {
    setReview(null);
    setActiveTaskId(null);
  }
  function adopt(value: KeyValue) {
    edit((state) => adoptKey(state, device.deviceId, mode, selected, value));
    closeResult();
    setError("已采用这次读回值，未写入键盘。");
  }
  const editorAppliedVoice = editing ? hostBaseline.current : appliedVoice;
  const voiceSettings: VoiceRouteSettings =
    draft?.voice?.settings ??
    (editorAppliedVoice &&
    JSON.stringify(editorAppliedVoice.action) === JSON.stringify(draft?.action)
      ? editorAppliedVoice.settings
      : {
          preset:
            draft?.action?.type === "consumer" && draft.action.usage === 207
              ? "systemDictation"
              : !editorAppliedVoice &&
                  draft?.action?.type === "shortcut" &&
                  draft.action.keyCode === 109 &&
                  !draft.action.modifiers.length
                ? "appTranscription"
                : "custom",
          policy: {
            shortPressAhaType: false,
            longPressAhaType: false,
            longPressThresholdMs: 500,
          },
        });
  const consumerSupported =
    platform.voice &&
    !platform.localWhisper &&
    selected === 0 &&
    device.information?.capabilities.consumerRoutes === "supported";
  const displayedAction = editing
    ? (draft?.action ?? null)
    : document
      ? observedAction(document, mode, selected)
      : null;
  const displayedDescription = editing
    ? draft?.description
    : current?.description;
  return (
    <section className="keymap-panel embedded-panel">
      <div className="inspector-heading">
        <h2>{displayedDescription || roleNames[selected]}</h2>
        <span className="badge">
          {draft?.dirty ? "未写入" : current ? "设备当前值" : "待核对"}
        </span>
      </div>
      {platform.voice && selected === 0 && !editing ? (
        <DeferredTranscripts runtime={runtime} />
      ) : null}
      <ConfigurationReadControl
        target={{ type: "key", mode, index: selected }}
        runtime={runtime}
        deviceId={device.deviceId}
        document={document}
        disabled={!ready || loading || locked}
        onRefresh={read}
        readbackMessage=""
      />
      <div className="readback-banner">
        <strong>
          {loading
            ? "设置读取中…"
            : document
              ? `已知 ${known} / 16 个键位`
              : "尚未读取键位"}
        </strong>
        <button
          className="text-button"
          disabled={!ready || loading || locked}
          onClick={() => void read()}
        >
          刷新已知键位
        </button>
      </div>
      {!ready && (
        <p className="inline-notice">设备尚未就绪，可以继续编辑本地草稿。</p>
      )}
      {!supportsWrite && online && (
        <p className="inline-notice">
          请更新 Runtime 以使用按键编辑与冲突核对。
        </p>
      )}
      {unsettled && (
        <p className="inline-notice">写入任务处理中或等待确认，草稿已保留。</p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {controller.storageError && (
        <p className="inline-error" role="alert">
          {controller.storageError}
        </p>
      )}
      {editing ? (
        <>
          <fieldset className="key-edit-fields" disabled={locked}>
            {supportsVoiceRoutes && draft?.action ? (
              <VoicePresetEditor
                settings={voiceSettings}
                action={draft.action}
                consumerSupported={consumerSupported}
                voice={voice}
                supportsAhaType={runtime.inspection?.methods.includes(
                  "ahatype.control",
                )}
                onChange={(settings, action) =>
                  edit((state) =>
                    editVoicePreset(
                      state,
                      device.deviceId,
                      mode,
                      hostBaseline.current,
                      settings,
                      action,
                    ),
                  )
                }
              />
            ) : (
              <ActionEditor
                allowConsumer={consumerSupported}
                action={draft?.action ?? null}
                onChange={(action) =>
                  edit((state) =>
                    editAction(state, device.deviceId, mode, selected, action),
                  )
                }
              />
            )}
            <label className="field-label">
              按键描述
              <input
                aria-label="按键描述"
                value={draft?.description ?? ""}
                maxLength={20}
                onChange={(event) =>
                  edit((state) =>
                    editDescription(
                      state,
                      device.deviceId,
                      mode,
                      selected,
                      event.target.value,
                    ),
                  )
                }
              />
            </label>
            <p className="field-hint">
              最多 20
              个英文、数字或符号。实体键盘切换模式时，屏幕会短暂显示按键描述。
            </p>
          </fieldset>
          {!!controller.workspace.devices[device.deviceId]?.history.length && (
            <button
              className="text-button"
              disabled={locked}
              onClick={() =>
                edit((state) => restoreDraft(state, device.deviceId))
              }
            >
              恢复上次同步前的草稿
            </button>
          )}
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
                !draft?.dirty ||
                !draft.action ||
                (draft.action.type === "consumer" && !consumerSupported) ||
                locked ||
                reading ||
                !supportsWrite ||
                !!controller.storageError
              }
              onClick={() => void save()}
            >
              {preparing || reading ? "设置读取中…" : "写入键盘"}
            </button>
          </div>
        </>
      ) : (
        <>
          <dl className="key-value-summary">
            {supportsVoiceRoutes && appliedVoice && (
              <>
                <dt>语音预设</dt>
                <dd>{voicePresetName(appliedVoice.settings.preset)}</dd>
              </>
            )}
            <dt>{selected === 0 ? "输入方式" : "按键动作"}</dt>
            <dd>{actionLabel(displayedAction)}</dd>
            {platform.voice && selected === 0 && (
              <VoiceBridge runtime={runtime} />
            )}
            <dt>按键描述</dt>
            <dd>{current ? current.description || "空描述" : "未读取"}</dd>
          </dl>
          {draft?.dirty && (
            <p className="inline-notice">
              此按键有本地未写入修改，点击“修改”继续编辑。
            </p>
          )}
          {!current && displayedAction && (
            <p className="field-hint">当前显示已知动作，完整键位尚待核对。</p>
          )}
          <button
            className="primary-button edit-button"
            disabled={locked || loading || reading}
            onClick={begin}
          >
            <StudioIcon name="pen" size={13} />
            修改
          </button>
        </>
      )}
      {outcome?.voiceConflict && (
        <Dialog
          title="语音预设已变化"
          initialFocus="action"
          onClose={closeResult}
          actions={
            <>
              <button className="secondary-button" onClick={closeResult}>
                取消
              </button>
              <button
                className="primary-button"
                onClick={() => {
                  const current = outcome.voiceConflict!.current;
                  commit((state) =>
                    reviewVoiceBaseline(state, device.deviceId, mode, current),
                  );
                  hostBaseline.current = structuredClone(current);
                  setActiveTaskId(null);
                  setError(null);
                }}
              >
                保留草稿，更新语音基线
              </button>
            </>
          }
        >
          <p>此模式的语音预设已被修改，本次未写入键盘。</p>
          <p>
            当前预设：
            {outcome.voiceConflict.current
              ? voicePresetName(outcome.voiceConflict.current.settings.preset)
              : "尚未设置"}
            。确认后保留你的草稿，下一次写入会重新核对硬件和语音预设。
          </p>
        </Dialog>
      )}
      {conflict && (
        <Dialog
          title="键盘当前值已变化"
          initialFocus="action"
          onClose={closeResult}
          actions={
            <>
              <button
                className="secondary-button"
                autoFocus
                onClick={closeResult}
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
                确认修改
              </button>
            </>
          }
        >
          <p>
            键盘当前：{actionLabel(conflict.action)}；描述：
            {conflict.description || "空描述"}
          </p>
          <p>
            本地修改：{actionLabel(draft?.action ?? null)}；描述：
            {draft?.description || "空描述"}
          </p>
          <p>采用读回值会更新本地草稿；确认修改会重新核对后写入当前按键。</p>
        </Dialog>
      )}
      {legacy && (
        <Dialog
          title="当前键位尚未核对"
          initialFocus="action"
          onClose={() => setLegacy(false)}
          actions={
            <>
              <button
                className="secondary-button"
                autoFocus
                onClick={() => setLegacy(false)}
              >
                返回读取
              </button>
              <button
                className="primary-button"
                onClick={() => void save({ legacyConfirmed: true })}
              >
                确认覆盖此按键
              </button>
            </>
          }
        >
          <p>
            请先从设备读取。旧固件无法读取时，可确认写入以下动作和描述；结果将保留为“已确认，未读回”。
          </p>
          <p>
            {actionLabel(draft?.action ?? null)}；
            {draft?.description || "空描述"}
          </p>
        </Dialog>
      )}
      {!conflict && outcome?.status === "completed" && (
        <Dialog
          title={
            outcome.verification === "verified"
              ? "写入并读回成功"
              : "已获确认，尚未读回"
          }
          onClose={closeResult}
          actions={
            <>
              <button className="secondary-button" onClick={closeResult}>
                继续编辑
              </button>
              <button
                className="primary-button"
                onClick={() => {
                  closeResult();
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
              ? "当前按键的动作和描述已核对。"
              : "已收到键盘确认，草稿保留，读取后再核对设备当前值。"}
          </p>
        </Dialog>
      )}
      {!conflict &&
        outcome &&
        ["failed", "cancelled"].includes(outcome.status) && (
          <p className="inline-error" role="alert">
            写入未完成，草稿已保留：
            {outcome.message === "CAPABILITY_UNVERIFIED"
              ? "尚未核对当前连接的 Voice 路由，请重新读取设备设置。"
              : outcome.message}
          </p>
        )}
    </section>
  );
}
