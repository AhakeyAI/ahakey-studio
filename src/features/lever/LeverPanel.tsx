import { useCallback, useEffect, useRef, useState } from "react";
import {
  describeError,
  editLever,
  normalizeError,
  readLever,
} from "../../runtime/client";
import type { ClientView, Device, LeverPosition } from "../../runtime/types";
import type { WorkspaceController } from "../workspace/useWorkspace";
import { Dialog } from "../../components/Dialog";
import { ShortcutRecorder } from "./ShortcutRecorder";
import { ActionEditor } from "../keymap/ActionEditor";
import { hasPendingWrites } from "../settings/model";
import {
  adopt,
  beginDraft,
  changePosition,
  decodeAction,
  encodeAction,
  markLever,
  observed,
  positionLabel,
  validatePositions,
  type LeverTask,
} from "./model";

const choices = ["自动批准", "手动批准", "快捷键", "宏", "不执行"];
function choice(p: LeverPosition) {
  return p.bindType === 0
    ? 0
    : p.bindType === 1
      ? 1
      : p.bindType === 2
        ? 4
        : p.action[0] === 0x74
          ? 3
          : 2;
}
function initial(index: number): LeverPosition {
  return index === 0
    ? { bindType: 0, action: [] }
    : index === 1
      ? { bindType: 1, action: [] }
      : index === 4
        ? { bindType: 2, action: [] }
        : { bindType: 3, action: index === 2 ? [0x73, 0] : [0x74, 2, 4, 0] };
}
export function LeverPanel({
  device,
  runtime,
  controller,
}: {
  device: Device;
  runtime: ClientView;
  controller: WorkspaceController;
}) {
  const [editing, setEditing] = useState(false),
    [reading, setReading] = useState(false),
    [preparing, setPreparing] = useState(false),
    [error, setError] = useState<string | null>(null),
    [active, setActive] = useState<string | null>(null);
  const readVersion = useRef(0);
  const alive = useRef(true),
    live = useRef(runtime);
  live.current = runtime;
  const ready =
    runtime.status === "connected" && device.connectionState === "ready";
  const connection = device.information?.connectionId;
  const current = ready ? observed(device) : null;
  const draft = controller.workspace.leverDrafts[device.deviceId];
  const task = controller.workspace.leverTasks.find(
    (t) => t.request.operationId === active,
  );
  const outcome = task?.reconciled ? task : null;
  const running = runtime.inspection?.snapshot.operations.some(
    (op) =>
      op.deviceId === device.deviceId &&
      ["accepted", "running"].includes(op.status),
  );
  const locked =
    !!running ||
    preparing ||
    hasPendingWrites(controller.workspace, device.deviceId);
  const supportsWrite = runtime.inspection?.methods.includes("lever.edit");
  const supportsRead = runtime.inspection?.methods.includes("lever.get");
  const invalid = draft
    ? validatePositions(draft.positions)
    : "先读取当前绑定。";
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      readVersion.current++;
    };
  }, []);
  useEffect(() => {
    readVersion.current++;
    setReading(false);
    setEditing(false);
    setActive(null);
    setError(null);
  }, [connection, runtime.generation]);
  const refresh = useCallback(async () => {
    if (live.current.status !== "connected") return;
    const generation = live.current.generation;
    const version = ++readVersion.current;
    setReading(true);
    setError(null);
    try {
      const result = await readLever(generation, device.deviceId);
      const connectedDevice = live.current.inspection?.snapshot.devices.find(
        (d) => d.deviceId === device.deviceId,
      );
      if (
        !alive.current ||
        version !== readVersion.current ||
        live.current.generation !== generation ||
        connectedDevice?.connectionState !== "ready" ||
        connectedDevice.information?.connectionId !==
          result.information?.connectionId
      )
        return;
      const value = observed(result);
      if (value)
        controller.commit((w) => beginDraft(w, device.deviceId, value));
    } catch (cause) {
      if (alive.current && version === readVersion.current)
        setError(describeError(cause));
    } finally {
      if (alive.current && version === readVersion.current) setReading(false);
    }
  }, [controller.commit, device.deviceId]);
  useEffect(() => {
    if (ready && supportsRead && !running) void refresh();
  }, [ready, supportsRead, connection, runtime.generation, refresh]);
  const begin = useCallback(() => {
    if (locked || reading || !current) return;
    try {
      controller.commit((w) => beginDraft(w, device.deviceId, current));
      setActive(null);
      setEditing(true);
    } catch (cause) {
      setError(describeError(cause));
    }
  }, [locked, reading, current, controller.commit, device.deviceId]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "e" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        begin();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [begin]);
  function update(index: number, value: LeverPosition) {
    try {
      controller.commit((w) =>
        changePosition(w, device.deviceId, index, value),
      );
      setError(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  async function save(reviewed?: LeverPosition[]) {
    if (locked || reading || !ready || !draft || invalid || !supportsWrite)
      return;
    const snapshot = structuredClone(draft),
      generation = runtime.generation;
    setPreparing(true);
    setActive(null);
    setError(null);
    try {
      const actual = await readLever(generation, device.deviceId);
      if (!alive.current) return;
      if (
        generation !== live.current.generation ||
        live.current.status !== "connected" ||
        actual.deviceId !== device.deviceId ||
        !observed(actual) ||
        !actual.information ||
        live.current.inspection?.snapshot.devices.find(
          (d) => d.deviceId === device.deviceId,
        )?.information?.connectionId !== actual.information?.connectionId
      )
        throw new Error("连接已变化，请重新读取拨杆绑定。");
      const task: LeverTask = {
        request: {
          operationId: crypto.randomUUID(),
          deviceId: device.deviceId,
          connectionId: actual.information.connectionId,
          baseline: structuredClone(reviewed ?? snapshot.baseline),
          positions: snapshot.positions,
        },
        revision: snapshot.revision,
        createdAt: new Date().toISOString(),
        status: "pending",
        message: null,
        reconciled: false,
      };
      controller.commit((w) => ({ ...w, leverTasks: [task, ...w.leverTasks] }));
      setActive(task.request.operationId);
      try {
        const result = await editLever(generation, task.request);
        controller.commit((w) =>
          markLever(w, task.request.operationId, result.status),
        );
        await controller.queryTask(task.request.operationId);
      } catch (cause) {
        const problem = normalizeError(cause);
        controller.commit((w) =>
          markLever(
            w,
            task.request.operationId,
            problem.outcomeUnknown ? "uncertain" : "rejected",
            problem.message,
          ),
        );
        throw cause;
      }
    } catch (cause) {
      if (alive.current) setError(describeError(cause));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }
  const values = editing ? draft?.positions : current;
  return (
    <section className="embedded-panel lever-panel">
      <div className="inspector-heading">
        <h2>拨动动作</h2>
        <span className="badge">
          {draft?.dirty ? "未写入" : current ? "设备当前值" : "待核对"}
        </span>
      </div>
      <p className="field-hint">两档独立设置，适用于所有模式。</p>
      <button
        className="text-button"
        disabled={!ready || !supportsRead || locked || reading}
        onClick={() => void refresh()}
      >
        {reading ? "读取中…" : "重新读取键盘绑定"}
      </button>
      {values?.map((p, index) => (
        <fieldset
          key={index}
          className="lever-position-editor"
          disabled={locked || reading}
        >
          <legend>{index === 0 ? "位置1：拨杆在上" : "位置2：拨杆在下"}</legend>
          {editing ? (
            <>
              <div
                className="lever-choice-row"
                role="radiogroup"
                aria-label={`${index === 0 ? "上" : "下"}档动作`}
              >
                {choices.map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={choice(p) === i}
                    onClick={() => {
                      if (choice(p) !== i) update(index, initial(i));
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {p.bindType === 3 ? (
                <div className="lever-action-detail">
                  {p.action[0] === 0x73 ? (
                    <ShortcutRecorder
                      onRecord={(keys) =>
                        update(index, {
                          bindType: 3,
                          action: [0x73, keys.length, ...keys],
                        })
                      }
                    />
                  ) : null}
                  {decodeAction(p.action) ? (
                    <ActionEditor
                      detailsOnly
                      maxMacroSteps={25}
                      action={decodeAction(p.action)}
                      onChange={(action) =>
                        update(index, {
                          bindType: 3,
                          action: encodeAction(action),
                        })
                      }
                    />
                  ) : (
                    <>
                      <p>当前动作无法完整编辑，原始数据已保留。</p>
                      <button onClick={() => update(index, initial(choice(p)))}>
                        重新设置动作
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <p className="field-hint">
                  {p.bindType === 0
                    ? "启用 AI 联动后，此档位允许后台处理审批请求。"
                    : p.bindType === 1
                      ? "此档位停止自动批准，沿用应用原有审批。"
                      : "拨到此位置不发送按键动作。"}
                </p>
              )}
            </>
          ) : (
            <p>{positionLabel(p)}</p>
          )}
        </fieldset>
      ))}
      {!values ? (
        <p className="field-hint">
          尚未读取可编辑的拨杆绑定。旧协议可显示档位，不能写入自定义两档绑定。
        </p>
      ) : null}
      {editing && draft && !draft.positions.some((p) => p.bindType === 0) ? (
        <p className="inline-notice">
          写入后将暂停自动批准，拨杆只执行你设置的动作。
        </p>
      ) : null}
      {editing && invalid ? (
        <p className="inline-error" role="alert">
          {invalid}
        </p>
      ) : null}
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
      {editing ? (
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
              reading ||
              !!invalid ||
              !draft?.dirty ||
              !supportsWrite ||
              !!controller.storageError
            }
            onClick={() => void save()}
          >
            {preparing ? "核对中…" : "写入键盘"}
          </button>
        </div>
      ) : (
        <>
          <p className="field-hint">
            {draft?.dirty ? "有本地未写入修改，点击“修改”继续编辑。" : ""}
          </p>
          <button
            className="primary-button"
            disabled={locked || reading || !current || !supportsWrite}
            onClick={begin}
          >
            修改
          </button>
        </>
      )}
      {outcome?.conflict ? (
        <Dialog
          title="键盘当前值已变化"
          onClose={() => setActive(null)}
          initialFocus="action"
          actions={
            <>
              <button
                className="secondary-button"
                onClick={() => setActive(null)}
              >
                取消
              </button>
              <button
                className="secondary-button"
                onClick={() => {
                  controller.commit((w) =>
                    adopt(w, device.deviceId, outcome.conflict!.current),
                  );
                  setActive(null);
                  setError("已采用这次读回值，未写入键盘。");
                }}
              >
                采用这次读回值
              </button>
              <button
                className="primary-button"
                onClick={() => void save(outcome.conflict!.current)}
              >
                确认覆盖这次读回值
              </button>
            </>
          }
        >
          <p>
            键盘当前：{outcome.conflict.current.map(positionLabel).join(" / ")}
          </p>
          <p>待写入：{draft?.positions.map(positionLabel).join(" / ")}</p>
        </Dialog>
      ) : outcome ? (
        <Dialog
          title={outcome.verified ? "拨杆绑定已确认" : "拨杆绑定未确认"}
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
            {outcome.verified
              ? outcome.wrote
                ? "两档绑定已通过写后读回确认。"
                : "两档绑定与键盘一致，未重复写入。"
              : outcome.message === "LEVER_READBACK_MISMATCH"
                ? "写入已应答，但读回不一致。草稿已保留，请重新读取核对。"
                : `设置未确认，草稿已保留。${outcome.message ?? ""}`}
          </p>
        </Dialog>
      ) : null}
    </section>
  );
}
