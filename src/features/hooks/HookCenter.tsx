import { platform } from "../../platform";
import { useEffect, useRef, useState } from "react";
import type { ClientView, Device, HookPreferences } from "../../runtime/types";
import { hooksRequest, describeError } from "../../runtime/client";
import { actionLabel } from "../keymap/ActionEditor";
import { leverLabel, leverPositionLabel } from "../workspace/KeyboardCanvas";
import { TerminalFocus } from "../../platform/macos/TerminalFocus";
import { TaskPresentation, hasControls } from "../settings/DeviceControls";
import { HookDirectory, names } from "./ToolConnection";

const hosts = { orca: "Orca", t3Code: "T3 Code", lobeHub: "LobeHub" };
const toolName = (id: string) => names[id as keyof typeof names] ?? id;
const statuses: Record<string, string> = {
  working: "工作中",
  waiting: "等待确认",
  idle: "空闲",
  done: "已完成",
  error: "出错",
};
function usage(value: number | null) {
  return value == null
    ? "未录入"
    : actionLabel({ type: "shortcut", modifiers: [], keyCode: value }) +
        " · HID " +
        value;
}
export function HookCenter({
  runtime,
  device,
}: {
  runtime: ClientView;
  device?: Device;
}) {
  const snapshot = runtime.inspection?.snapshot;
  const hooks = snapshot?.hooks;
  const prefs = hooks?.preferences;
  const [input, setInput] = useState(
    platform.inputMonitor ? (prefs?.inputDeviceId ?? "") : "",
  );
  const [busy, setBusy] = useState(false);
  const [problem, error] = useState("");
  const [now, tick] = useState(Date.now);
  const pending =
    hooks?.approvals.filter((a) => a.decision === "pending") ?? [];
  const selecting = !!hooks?.learning;
  const active = useRef({ generation: runtime.generation, selecting: false });
  active.current = { generation: runtime.generation, selecting };
  useEffect(() => {
    if (!pending.length) return;
    const timer = window.setInterval(() => tick(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [pending.length]);
  useEffect(
    () => () => {
      const last = active.current;
      if (last.selecting)
        void hooksRequest(last.generation, "hooks.select", {
          learning: null,
          requestId: null,
        }).catch(() => {});
    },
    [],
  );
  if (!hooks || !prefs)
    return (
      <>
        <p className="inline-notice">请连接支持 AI 联动的 Runtime。</p>
        <HookDirectory runtime={runtime} />
      </>
    );
  const live = runtime.status === "connected";
  const bound =
    live &&
    prefs.enabled &&
    prefs.deviceId === device?.deviceId &&
    device?.connectionState === "ready";
  const inputs = snapshot?.input;
  const listening =
    inputs?.status === "listening" &&
    inputs.devices.some((i) => i.inputDeviceId === prefs.inputDeviceId);
  const ready = live && device?.connectionState === "ready";
  const alert = async (
    method: Parameters<typeof hooksRequest>[1],
    params: unknown,
  ) => {
    setBusy(true);
    error("");
    try {
      await hooksRequest(runtime.generation, method, params);
    } catch (e) {
      error(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  const configure = (params: Partial<HookPreferences>) =>
    alert("hooks.configure", { ...prefs, ...params });
  const choose = (requestId: string | null, learning: string | null = null) =>
    alert("hooks.select", { requestId, learning });
  return (
    <div className="control-stack hook-center">
      <div className="section-heading">
        <h3>{pending.length ? "等待确认 · " + pending.length : "审批队列"}</h3>
        <span>
          {live ? (prefs.enabled ? "联动已开启" : "联动已暂停") : "后台未连接"}
        </span>
      </div>
      {problem && (
        <p role="alert" className="inline-error">
          {problem}
        </p>
      )}
      {pending.length === 0 && (
        <p className="field-hint">
          暂无待审批请求。工具请求授权时，核对操作内容后可在此批准或拒绝一次。
        </p>
      )}
      {pending.map((item) => {
        const seconds = Math.max(0, Math.ceil((item.expiresAtMs - now) / 1000));
        const disabled =
          !live || busy || !seconds || !prefs.enabled || selecting;
        const ctx = item.context;
        const selected = hooks.selectedRequestId === item.requestId;
        return (
          <article className="approval-card" key={item.requestId}>
            <div className="section-heading">
              <h3>
                {toolName(ctx.tool)} · {ctx.toolName || ctx.event}
              </h3>
              <strong>{seconds ? seconds + " 秒" : "已超时"}</strong>
            </div>
            <p>
              {ctx.cwd} · {ctx.sessionId}
            </p>
            <pre>{ctx.summary || "工具未提供操作摘要"}</pre>
            <div className="voice-actions">
              {pending.length > 1 && (
                <button
                  className="secondary-button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => choose(selected ? null : item.requestId)}
                >
                  {selected ? "取消实体键选择" : "用实体键处理此项"}
                </button>
              )}
              {(
                [
                  ["defer", "交还工具"],
                  ["deny", "拒绝本次"],
                  ["allow", "批准本次"],
                ] as const
              ).map(([decision, label]) => (
                <button
                  className={
                    decision === "allow" ? "primary-button" : "secondary-button"
                  }
                  key={decision}
                  disabled={disabled}
                  onClick={() =>
                    alert("hooks.decide", {
                      requestId: item.requestId,
                      decision,
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </article>
        );
      })}
      <div className="approval-card">
        <div className="section-heading">
          <h3>{platform.inputMonitor ? "实体键与拨杆" : "屏幕审批与拨杆"}</h3>
          <span>{ready ? device?.name : "未连接"}</span>
        </div>
        {platform.inputMonitor && (
          <label className="field-label">
            按键监听设备
            <select
              value={input}
              disabled={busy || !live}
              onChange={(e) => setInput(e.target.value)}
            >
              <option value="">仅使用屏幕审批</option>
              {inputs?.devices.map((d) => (
                <option key={d.inputDeviceId} value={d.inputDeviceId}>
                  {d.name} · {d.inputDeviceId}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="voice-actions">
          <button
            className="primary-button"
            disabled={
              busy ||
              !ready ||
              !!pending.length ||
              selecting ||
              (!!input &&
                !inputs?.devices.some((d) => d.inputDeviceId === input))
            }
            onClick={() =>
              configure({
                enabled: true,
                deviceId: device?.deviceId,
                inputDeviceId: input || null,
                allowAutomatic: false,
                ...(prefs.inputDeviceId !== input ||
                prefs.deviceId !== device?.deviceId
                  ? { approveUsage: null, rejectUsage: null }
                  : {}),
              })
            }
          >
            {bound ? "保存关联" : "开启手动审批"}
          </button>
          {prefs.enabled && (
            <button
              className="secondary-button"
              disabled={!live || busy}
              onClick={() =>
                configure({
                  enabled: false,
                  inputDeviceId: null,
                  approveUsage: null,
                  rejectUsage: null,
                  allowAutomatic: false,
                })
              }
            >
              暂停联动并交还请求
            </button>
          )}
        </div>
        {platform.inputMonitor && (
          <>
            <p className="field-hint">
              更换关联设备后需重新录入。录入时只按一个实体键，Voice
              键和组合键不参与。
            </p>
            {(["approve", "reject"] as const).map((which) => (
              <div className="binding-line" key={which}>
                <span>{which === "approve" ? "批准键" : "拒绝键"}</span>
                <strong>
                  {usage(
                    which === "approve"
                      ? prefs.approveUsage
                      : prefs.rejectUsage,
                  )}
                </strong>
                <button
                  className="secondary-button"
                  disabled={
                    !bound ||
                    !listening ||
                    busy ||
                    prefs.inputDeviceId !== input ||
                    !!pending.length ||
                    (selecting && hooks.learning !== which)
                  }
                  onClick={() =>
                    choose(null, hooks.learning === which ? null : which)
                  }
                >
                  {hooks.learning === which
                    ? "正在等待按键，取消录入"
                    : which === "approve"
                      ? "录入批准键"
                      : "录入拒绝键"}
                </button>
              </div>
            ))}
          </>
        )}
        <p>
          拨杆 · {leverPositionLabel(ready ? device?.leverPosition : null)} ·{" "}
          {leverLabel(
            ready && device?.information?.lever ? device.lever : null,
          )}
        </p>
        <label className="voice-check">
          <input
            type="checkbox"
            checked={!!prefs.allowAutomatic}
            disabled={
              !bound ||
              busy ||
              selecting ||
              !!pending.length ||
              (!prefs.allowAutomatic &&
                device?.information?.lever?.source !== "readback")
            }
            onChange={(e) => configure({ allowAutomatic: e.target.checked })}
          />
          允许拨杆在自动档批准后续请求
        </label>
        <p className="field-hint">
          仅对支持审批的工具生效。切回手动档后逐次确认。
        </p>
      </div>
      {bound && device && hasControls({ device, runtime }) && (
        <TaskPresentation
          key={device.information?.connectionId}
          device={device}
          runtime={runtime}
          disabled={busy || selecting || !!pending.length}
        />
      )}
      {platform.terminalFocus &&
        runtime.inspection?.methods.includes("hooks.foreground") && (
          <TerminalFocus />
        )}
      <div className="approval-card">
        <h3>最近会话</h3>
        {!hooks.sessions.length && (
          <p className="field-hint">尚未收到工具事件。</p>
        )}
        {hooks.sessions.slice(0, 12).map((s) => (
          <div className="binding-line" key={s.tool + s.sessionId}>
            <strong>
              {s.host ? hosts[s.host] + " · " : ""}
              {toolName(s.tool)}
            </strong>
            <span title={s.cwd}>
              {s.cwd.split("/").pop() || s.sessionId} · {s.event}
            </span>
            <span>
              {statuses[s.status] ?? s.status} ·{" "}
              {new Date(s.updatedAtMs).toLocaleTimeString()}
            </span>
          </div>
        ))}
      </div>
      <HookDirectory runtime={runtime} />
    </div>
  );
}
