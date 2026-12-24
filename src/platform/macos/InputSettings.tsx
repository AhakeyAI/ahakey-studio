import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  activateInput,
  describeError,
  readInputSettings,
  saveInputSettings,
  type InputSettingsState,
} from "../../runtime/client";
import type { ClientView } from "../../runtime/types";

function useController(runtime: ClientView, active: boolean) {
  const [current, setCurrent] = useState<{
    generation: number;
    data: InputSettingsState;
  }>();
  const [readError, setReadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState<string | null>(null);
  const revision = useRef(0);
  const saving = useRef(false);
  const generation = runtime.generation;
  const online = runtime.status === "connected";
  const snapshot = online ? runtime.inspection?.snapshot : undefined;
  const instance = snapshot?.instanceId;
  const settings =
    current?.generation === generation ? current.data : undefined;
  useEffect(() => {
    if (!active || busy || !isTauri()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const version = revision.current;
      const valid = () =>
        !stopped && !saving.current && version === revision.current;
      try {
        const data = await readInputSettings();
        if (valid()) {
          setCurrent({ generation, data });
          setReadError(null);
        }
      } catch (cause) {
        if (valid()) setReadError(describeError(cause));
      } finally {
        if (!stopped) timer = setTimeout(poll, 2000);
      }
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, generation, online, busy]);
  useEffect(() => {
    if (!restarting) return;
    if (instance && instance !== restarting) {
      setRestarting(null);
      return;
    }
    if (busy) return;
    const timeout = setTimeout(() => {
      setRestarting(null);
      setActionError("等待后台重新连接超时，请到「系统与权限」检查 Runtime。");
    }, 15000);
    return () => clearTimeout(timeout);
  }, [restarting, instance, busy]);
  useEffect(() => {
    if (instance && snapshot?.input?.status === "listening")
      setActionError(null);
  }, [instance, snapshot?.input?.status]);
  const problem = !online
    ? "等待 Runtime 连接。"
    : (readError ??
      (!settings
        ? "正在检查后台设置…"
        : !settings.editable
          ? "当前后台独立运行，请从它的启动来源授权。"
          : settings.mock
            ? "模拟模式不使用系统权限。"
            : (settings.guideError ??
              (settings.active === null ? "请先启动 Studio 后台。" : null))));
  const voice = snapshot?.voice;
  const occupied =
    voice?.pressPending ||
    ["recording", "finalizing", "processing", "inserting"].includes(
      voice?.status ?? "",
    ) ||
    snapshot?.operations.some((op) =>
      ["accepted", "running"].includes(op.status),
    ) ||
    snapshot?.hooks?.approvals.some((a) => a.decision === "pending") ||
    !!snapshot?.hooks?.learning;
  async function change(enabled: boolean, restart = false) {
    if (saving.current || restarting || !settings?.editable) return;
    if (
      restart &&
      (!instance ||
        problem ||
        occupied ||
        snapshot?.input?.permission !== "granted")
    )
      return;
    revision.current++;
    saving.current = true;
    setBusy(true);
    setActionError(null);
    try {
      if (restart && instance) {
        setRestarting(instance);
        await activateInput(instance);
      } else {
        const data = await saveInputSettings(enabled);
        setCurrent({ generation, data });
        setReadError(null);
      }
    } catch (cause) {
      setRestarting(null);
      setActionError(describeError(cause));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return {
    settings,
    problem,
    readError,
    actionError,
    change,
    busy: busy || !!restarting,
    restarting,
    occupied,
    canGuide: !problem && !busy && !restarting,
    input: snapshot?.input,
  };
}

const Context = createContext<ReturnType<typeof useController> | null>(null);
export function InputProvider({
  runtime,
  active,
  children,
}: {
  runtime: ClientView;
  active: boolean;
  children: ReactNode;
}) {
  const controller = useController(runtime, active);
  return <Context.Provider value={controller}>{children}</Context.Provider>;
}
export function useInput() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing InputProvider");
  return value;
}

export function InputProgress({ disabled = false }: { disabled?: boolean }) {
  const {
    settings,
    problem,
    actionError,
    change,
    busy,
    occupied,
    input,
    restarting,
  } = useInput();
  const needsStart =
    input?.permission === "granted" &&
    (input.status === "disabled" || input.status === "error");
  const devices = input?.devices ?? [];
  const ready =
    input?.permission === "granted" &&
    input.status === "listening" &&
    devices.length > 0;
  let message: string;
  if (restarting) message = "正在重启后台，连接恢复后会自动检测键盘。";
  else if (ready && !problem)
    message =
      "已检测到 " +
      devices.map((d) => d.name).join("、") +
      "。输入监听已就绪。";
  else if (problem) message = problem;
  else if (!settings?.available)
    message = "缺少输入组件，请安装完整的 Studio。";
  else if (needsStart)
    message = occupied
      ? "请等待当前语音、设备操作或审批结束。"
      : "输入监控已授权。启用后台输入观察将重启 Runtime，键盘会短暂断开。";
  else if (input?.permission === "granted")
    message = "正在检测实体键盘，请确认键盘已开机并连接到这台 Mac。";
  else if (input?.status === "error")
    message = "输入组件未能正常运行，请在系统与权限中恢复 Runtime。";
  else message = "请先将后台组件拖入输入监控列表并打开开关。";
  return (
    <div className="input-progress">
      <p role="status">{message}</p>
      {needsStart && !problem && settings?.available && !restarting && (
        <button
          className="primary-button"
          disabled={busy || disabled || occupied}
          onClick={() => void change(true, true)}
        >
          启用并重启后台
        </button>
      )}
      {actionError && (
        <p role="alert" className="inline-error">
          {actionError}
        </p>
      )}
    </div>
  );
}

export function InputSettings() {
  const { settings, change, readError, busy } = useInput();
  if (!isTauri()) return null;
  return (
    <div className="input-settings" role="region" aria-label="后台输入观察设置">
      <label className="input-toggle">
        <input
          type="checkbox"
          checked={settings?.enabled ?? false}
          disabled={
            busy ||
            !settings?.editable ||
            (!settings.available && !settings.enabled)
          }
          onChange={(event) => void change(event.target.checked)}
        />
        后台输入观察
      </label>
      {settings && !settings.editable && (
        <p>当前后台独立运行，请在启动来源更改设置。</p>
      )}
      {settings?.editable &&
        settings.active !== null &&
        settings.active !== settings.enabled && (
          <p className="inline-notice">已保存，等待下次后台启动。</p>
        )}
      {readError && (
        <p className="inline-error" role="alert">
          {readError}
        </p>
      )}
    </div>
  );
}
