import { useEffect, useRef, useState } from "react";
import { Playback } from "./Playback";
import { Dialog } from "../../components/Dialog";
import {
  describeError,
  editScreen,
  limitResource,
  normalizeError,
  prepareResource,
  readConfiguration,
  readOled,
} from "../../runtime/client";
import type {
  ClientView,
  Device,
  OledBaseline,
  OledDocument,
  OledTarget,
  PreparedResource,
} from "../../runtime/types";
import type { WorkspaceController } from "../workspace/useWorkspace";
import { hasPendingWrites } from "../settings/model";
import { OperationDialog } from "../tasks/OperationDialog";
import { ImageComposer, inspectImage, type ImageSource } from "./ImageComposer";
import { targetLabel } from "./model";
import {
  clearScreenResource,
  adoptScreen,
  beginScreen,
  markScreen,
  prepareScreen,
  resourceMatches,
  scopeTargets,
  ScreenChanged,
  screenTargets,
  setScreenResources,
  slotId,
  unsettledScreen,
  type ScreenTask,
} from "./screenModel";

const labels = ["进行中", "等待处理", "已完成"];
async function thumbnail(bytes: Uint8Array): Promise<string | undefined> {
  try {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 80;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, 160, 80);
    bitmap.close();
    return canvas.toDataURL("image/png");
  } catch {
    return undefined;
  }
}
export function OledPanel({
  device,
  runtime,
  controller,
  initialMode = 0,
}: {
  device: Device;
  runtime: ClientView;
  controller: WorkspaceController;
  onSubmitted: (id: string) => void;
  initialMode?: number;
}) {
  const [document, setDocument] = useState<{
    value: OledDocument;
    generation: number;
    connection?: string;
    epoch: string;
  } | null>(null);
  const [editing, setEditing] = useState(false),
    [multi, setMulti] = useState(false),
    [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false),
    [preparing, setPreparing] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<OledBaseline[] | null>(null),
    [active, setActive] = useState<string | null>(null),
    [showProgress, setShowProgress] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    task: ScreenTask;
    generation: number;
    connection?: string;
  } | null>(null);
  const [composer, setComposer] = useState<{
    source: ImageSource;
    target: OledTarget;
    selection: number;
  } | null>(null);
  const [preview, showPreview] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const live = useRef(runtime),
    alive = useRef(true),
    readVersion = useRef(0),
    selection = useRef(0);
  live.current = runtime;
  const connection = device.information?.connectionId,
    epoch = runtime.configurationEpochs[device.deviceId] ?? "0";
  const ready =
    runtime.status === "connected" && device.connectionState === "ready";
  const running = runtime.inspection?.snapshot.operations.some(
    (op) =>
      op.deviceId === device.deviceId &&
      ["accepted", "running"].includes(op.status),
  );
  const locked =
    preparing ||
    !!running ||
    hasPendingWrites(controller.workspace, device.deviceId);
  const supported =
    runtime.inspection?.methods.includes("oled.edit") &&
    runtime.inspection.methods.includes("resource.limitFrames");
  const current =
    ready &&
    document?.generation === runtime.generation &&
    document.connection === connection &&
    document.epoch === epoch
      ? document.value
      : null;
  const targets = screenTargets(initialMode, multi),
    scope = scopeTargets(initialMode, multi),
    selectedTarget = targets[selected];
  const draft = controller.workspace.screenDrafts[device.deviceId];
  const dirty = scope.filter((t) => draft?.slots[slotId(t)]?.dirty).length;
  const selectedSlot = draft?.slots[slotId(selectedTarget)];
  const task = controller.workspace.screenTasks.find(
    (t) => t.request.operationId === active,
  );
  const pending = controller.workspace.screenTasks.find(
    (t) => t.request.deviceId === device.deviceId && unsettledScreen(t),
  );
  const conflict = review ?? task?.conflict?.current;
  const legacy = controller.workspace.oledDrafts[device.deviceId];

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
  async function refresh() {
    const generation = live.current.generation,
      version = ++readVersion.current;
    const expectedConnection = live.current.inspection?.snapshot.devices.find(
      (d) => d.deviceId === device.deviceId,
    )?.information?.connectionId;
    const readEpoch = live.current.configurationEpochs[device.deviceId] ?? "0";
    if (live.current.status !== "connected") return;
    setLoading(true);
    setError(null);
    try {
      const value = await readOled(generation, device.deviceId);
      if (
        version === readVersion.current &&
        sameSession(generation, expectedConnection)
      )
        setDocument({
          value,
          generation,
          connection: expectedConnection,
          epoch: readEpoch,
        });
    } catch (cause) {
      if (version === readVersion.current && alive.current)
        setError(describeError(cause));
    } finally {
      if (version === readVersion.current && alive.current) setLoading(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      selection.current++;
      readVersion.current++;
    };
  }, []);
  useEffect(() => {
    selection.current++;
    readVersion.current++;
    setEditing(false);
    setReview(null);
    setActive(null);
    setShowProgress(false);
    setComposer(null);
    setConfirmation(null);
    setPreparing(false);
  }, [connection, runtime.generation]);
  useEffect(() => {
    if (ready && !running) void refresh();
    return () => {
      readVersion.current++;
    };
  }, [ready, running, connection, runtime.generation, epoch]);
  useEffect(
    () => () => {
      if (composer) URL.revokeObjectURL(composer.source.url);
    },
    [composer],
  );
  function begin() {
    if (!current || !supported || locked || loading) return;
    try {
      controller.commit((w) => beginScreen(w, device.deviceId, current, scope));
      setEditing(true);
      setError(null);
      setActive(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.metaKey && event.key.toLowerCase() === "e" && !editing) {
        event.preventDefault();
        begin();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function changeScope(value: boolean) {
    if (locked || preparing) return;
    try {
      if (editing && current)
        controller.commit((w) =>
          beginScreen(
            w,
            device.deviceId,
            current,
            scopeTargets(initialMode, value),
          ),
        );
      selection.current++;
      setComposer(null);
      setMulti(value);
      setSelected(0);
      setReview(null);
      setActive(null);
      setError(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  async function storeResource(
    resource: PreparedResource,
    filename: string,
    target: OledTarget,
    id: number,
    generation: number,
    expectedConnection: string | undefined,
    preview?: string,
  ) {
    const fallback =
      target.kind === "modeState" && target.state === "done"
        ? await limitResource(generation, resource.resourceId, 8)
        : null;
    if (
      id !== selection.current ||
      !sameSession(generation, expectedConnection)
    )
      return;
    const values = [{ target, resource, filename, thumbnail: preview }];
    if (fallback && target.kind === "modeState")
      values.push({
        target: { kind: "modeDefault", mode: target.mode },
        resource: fallback,
        filename,
        thumbnail: preview,
      });
    controller.commit((w) => setScreenResources(w, device.deviceId, values));
  }
  async function prepareFile(file: File, target: OledTarget, id: number) {
    const generation = runtime.generation,
      expectedConnection = connection;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const resource = await prepareResource(bytes);
    if (
      id !== selection.current ||
      !sameSession(generation, expectedConnection)
    )
      return;
    const preview = await thumbnail(bytes);
    await storeResource(
      resource,
      file.name,
      target,
      id,
      generation,
      expectedConnection,
      preview,
    );
  }
  async function selectFile(file?: File) {
    if (!file || !editing || locked) return;
    const id = ++selection.current,
      target = selectedTarget;
    setPreparing(true);
    setError(null);
    try {
      if (!file.size || file.size > 2 * 1024 * 1024)
        throw new Error("请选择不超过 2 MiB 的 PNG、JPEG 或 GIF 图片。");
      const source = await inspectImage(
        file,
        new Uint8Array(await file.arrayBuffer()),
      );
      if (id !== selection.current || !alive.current) {
        if (source) URL.revokeObjectURL(source.url);
        return;
      }
      if (source) setComposer({ source, target, selection: id });
      else await prepareFile(file, target, id);
    } catch (cause) {
      if (id === selection.current && alive.current)
        setError(describeError(cause));
    } finally {
      if (id === selection.current && alive.current) setPreparing(false);
    }
  }
  async function applyCrop(file: File) {
    if (!composer) return;
    const { target, selection: id } = composer;
    setComposer(null);
    setPreparing(true);
    try {
      await prepareFile(file, target, id);
    } catch (cause) {
      if (id === selection.current && alive.current)
        setError(describeError(cause));
    } finally {
      if (id === selection.current && alive.current) setPreparing(false);
    }
  }
  async function useLegacy() {
    if (!legacy || !editing || locked) return;
    const id = ++selection.current,
      generation = runtime.generation;
    setPreparing(true);
    setError(null);
    try {
      const resource = await limitResource(
        generation,
        legacy.resource.resourceId,
        12,
      );
      await storeResource(
        resource,
        legacy.filename,
        selectedTarget,
        id,
        generation,
        connection,
      );
    } catch (cause) {
      if (alive.current) setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }
  async function save(reviewed: OledBaseline[] = []) {
    if (!editing || !ready || locked || !dirty || controller.storageError)
      return;
    const generation = runtime.generation,
      expectedConnection = connection,
      id = ++selection.current;
    setPreparing(true);
    setError(null);
    setReview(null);
    setActive(null);
    try {
      const [value, configuration] = await Promise.all([
        readOled(generation, device.deviceId),
        readConfiguration(generation, device.deviceId),
      ]);
      if (
        id !== selection.current ||
        !sameSession(generation, expectedConnection)
      )
        return;
      setDocument({
        value,
        generation,
        connection: expectedConnection,
        epoch: live.current.configurationEpochs[device.deviceId] ?? "0",
      });
      const proposal = prepareScreen(
        controller.current.current,
        device.deviceId,
        value,
        configuration.baseToken,
        scope,
        reviewed,
      );
      setConfirmation({
        task: proposal,
        generation,
        connection: expectedConnection,
      });
    } catch (cause) {
      if (id === selection.current && alive.current) {
        if (cause instanceof ScreenChanged) setReview(cause.current);
        else setError(describeError(cause));
      }
    } finally {
      if (id === selection.current && alive.current) setPreparing(false);
    }
  }
  async function submit() {
    if (!confirmation || preparing) return;
    const {
      task: proposal,
      generation,
      connection: expectedConnection,
    } = confirmation;
    if (!sameSession(generation, expectedConnection)) {
      setConfirmation(null);
      setError("键盘连接已变化，请重新核对画面。");
      return;
    }
    setPreparing(true);
    try {
      controller.commit((w) => ({
        ...w,
        screenTasks: [proposal, ...w.screenTasks],
      }));
      setConfirmation(null);
      setActive(proposal.request.operationId);
      setShowProgress(true);
      try {
        const accepted = await editScreen(generation, proposal.request);
        controller.commit((w) =>
          markScreen(w, proposal.request.operationId, accepted.status),
        );
      } catch (cause) {
        const error = normalizeError(cause);
        controller.commit((w) =>
          markScreen(
            w,
            proposal.request.operationId,
            error.outcomeUnknown ? "uncertain" : "rejected",
            error.message,
          ),
        );
      }
      await controller.queryTask(proposal.request.operationId);
    } catch (cause) {
      if (alive.current) setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }
  function adopt(current: OledBaseline[]) {
    try {
      controller.commit((w) => adoptScreen(w, device.deviceId, current));
      setReview(null);
      setActive(null);
      setError(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  return (
    <section
      className="screen-panel"
      aria-label="屏幕画面"
      data-retain-webview={preparing || !!composer}
    >
      <div className="screen-body">
        <p className="field-hint">
          单任务画面跟随当前键位模式，多任务画面由四个模式共用。
        </p>
        <div className="screen-scope" role="group" aria-label="画面范围">
          <button
            aria-pressed={!multi}
            disabled={locked || loading}
            onClick={() => changeScope(false)}
          >
            单任务
          </button>
          <button
            aria-pressed={multi}
            disabled={locked || loading}
            onClick={() => changeScope(true)}
          >
            多任务
          </button>
        </div>
        <div className="screen-states">
          {targets.map((target, index) => {
            const slot = draft?.slots[slotId(target)],
              entry = current?.entries.find(
                (e) => slotId(e.target) === slotId(target),
              );
            const known =
              !!entry &&
              slot?.baseline?.profile === current?.profile &&
              resourceMatches(entry, slot?.resource);
            const preview =
              editing && slot?.dirty
                ? slot.thumbnail
                : known
                  ? slot?.thumbnail
                  : undefined;
            return (
              <button
                key={slotId(target)}
                className="screen-state"
                aria-label={`${labels[index]}画面`}
                aria-pressed={selected === index}
                disabled={locked}
                onClick={() => {
                  selection.current++;
                  setComposer(null);
                  setSelected(index);
                }}
              >
                <span className="screen-thumbnail">
                  {preview ? (
                    <img
                      src={preview}
                      alt={`${labels[index]}${editing && slot?.dirty ? "草稿" : "已确认画面"}`}
                    />
                  ) : (
                    <span>
                      {entry?.valid ? "已存画面" : entry ? "空画面" : "未读取"}
                    </span>
                  )}
                </span>
                <strong>{labels[index]}</strong>
                <small>
                  {editing && slot?.dirty
                    ? "待写入"
                    : entry?.valid
                      ? `${entry.frameCount} 帧`
                      : "—"}
                </small>
              </button>
            );
          })}
        </div>
        <p className="field-hint">
          {loading
            ? "设置读取中…"
            : current
              ? "已读取当前画面信息。"
              : "尚未读取当前画面。"}
          <button
            className="text-button"
            disabled={!ready || locked || loading}
            onClick={() => void refresh()}
          >
            刷新
          </button>
        </p>
        {editing ? (
          <div className="screen-file-editor">
            <label className="field-label">
              {labels[selected]}画面
              <input
                key={`${multi}:${selected}`}
                aria-label="选择画面文件"
                ref={fileInput}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/gif"
                disabled={locked || loading}
                onChange={(event) => void selectFile(event.target.files?.[0])}
              />
            </label>
            <button
              className="secondary-button"
              disabled={locked || loading}
              onClick={() => fileInput.current?.click()}
            >
              选择图片或动图…
            </button>
            {selectedSlot?.resource && (
              <div className="voice-actions">
                {runtime.inspection?.methods.includes("resource.preview") && (
                  <button
                    disabled={!ready || preparing}
                    onClick={() => showPreview(true)}
                  >
                    预览画面
                  </button>
                )}
                <button
                  disabled={locked || !!pending || loading}
                  title="清空本地素材，保留键盘上的画面"
                  onClick={() => {
                    ++selection.current;
                    setReview(null);
                    setError(null);
                    if (fileInput.current) fileInput.current.value = "";
                    controller.commit((w) =>
                      clearScreenResource(w, device.deviceId, selectedTarget),
                    );
                  }}
                >
                  清空本地素材
                </button>
                {preview && (
                  <Playback
                    key={
                      runtime.generation +
                      ":" +
                      selectedSlot.resource.resourceId
                    }
                    resource={selectedSlot.resource}
                    generation={runtime.generation}
                    onClose={() => showPreview(false)}
                  />
                )}
              </div>
            )}
            {selectedSlot?.resource ? (
              <p>
                {selectedSlot.filename} · {selectedSlot.resource.frameCount} 帧
                {selectedSlot.dirty ? " · 本地草稿" : ""}
              </p>
            ) : null}
            <p className="field-hint">
              PNG、JPEG 或 GIF；160 × 80，最多 12 帧。静态图片可裁剪。
            </p>
            {!multi && selected === 2 ? (
              <p className="field-hint">
                已完成画面同时用作本模式的默认图，默认图自动保留最多 8 帧。
              </p>
            ) : null}
            {legacy ? (
              <div className="inline-notice">
                <p>保留的旧素材：{legacy.filename}，尚未指定画面。</p>
                <button
                  className="text-button"
                  disabled={locked}
                  onClick={() => void useLegacy()}
                >
                  用于当前状态
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        {!!dirty && (
          <p className="inline-notice">
            有 {dirty} 个画面槽位待写入
            {editing ? "。" : "，点击“修改”继续编辑。"}
          </p>
        )}
        {!supported && runtime.status === "connected" ? (
          <p className="inline-notice">请更新配套 Runtime 后编辑画面。</p>
        ) : null}
        {pending ? (
          <button
            className="secondary-button"
            onClick={() => {
              setActive(pending.request.operationId);
              setShowProgress(true);
            }}
          >
            查看未完成写入
          </button>
        ) : null}
        {error || controller.storageError ? (
          <p className="inline-error" role="alert">
            {error ?? controller.storageError}
          </p>
        ) : null}
      </div>
      {editing ? (
        <div className="screen-actions">
          <button
            className="secondary-button"
            disabled={preparing}
            onClick={() => {
              selection.current++;
              setEditing(false);
              setComposer(null);
              setReview(null);
              setActive(null);
            }}
          >
            返回
          </button>
          <button
            className="primary-button"
            disabled={
              !ready || locked || loading || !dirty || !!controller.storageError
            }
            onClick={() => void save()}
          >
            {preparing ? "核对中…" : "写入键盘"}
          </button>
        </div>
      ) : (
        <button
          className="primary-button"
          disabled={
            !current ||
            !supported ||
            locked ||
            loading ||
            !!controller.storageError
          }
          onClick={begin}
        >
          修改
        </button>
      )}
      {confirmation ? (
        <Dialog
          title="写入屏幕画面"
          initialFocus="action"
          onClose={() => setConfirmation(null)}
          actions={
            <>
              <button
                className="secondary-button"
                disabled={preparing}
                onClick={() => setConfirmation(null)}
              >
                取消
              </button>
              <button
                className="primary-button"
                disabled={preparing}
                onClick={() => void submit()}
              >
                确认写入
              </button>
            </>
          }
        >
          <p>将替换 {device.name} 的以下画面：</p>
          <ul>
            {confirmation.task.request.items.map((item) => (
              <li key={slotId(item.target)}>
                {targetLabel(item.target)}：
                {confirmation.task.submitted[slotId(item.target)].filename}
              </li>
            ))}
          </ul>
        </Dialog>
      ) : null}
      {showProgress && active ? (
        <OperationDialog
          id={active}
          runtime={runtime}
          controller={controller}
          onClose={() => setShowProgress(false)}
          onContinue={() => {
            setShowProgress(false);
            setActive(null);
          }}
          onFinish={() => {
            setShowProgress(false);
            setActive(null);
            setEditing(false);
          }}
        />
      ) : null}
      {!showProgress && conflict?.length ? (
        <Dialog
          title="键盘画面已变化"
          initialFocus="action"
          onClose={() => {
            setReview(null);
            setActive(null);
          }}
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
                采用这次键盘画面
              </button>
              <button
                className="primary-button"
                disabled={locked}
                onClick={() => void save(conflict)}
              >
                确认覆盖这次读回值
              </button>
            </>
          }
        >
          <p>以下画面与开始编辑时不同，确认覆盖后会再次读取并核对。</p>
          <ul>
            {conflict.map((b) => (
              <li key={slotId(b.entry.target)}>
                {targetLabel(b.entry.target)}：
                {b.entry.valid ? `${b.entry.frameCount} 帧` : "空画面"}
              </li>
            ))}
          </ul>
        </Dialog>
      ) : null}
      {composer ? (
        <ImageComposer
          source={composer.source}
          onApply={(file) => void applyCrop(file)}
          onClose={() => {
            selection.current++;
            setComposer(null);
          }}
        />
      ) : null}
    </section>
  );
}
