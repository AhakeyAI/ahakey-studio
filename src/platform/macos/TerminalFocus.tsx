import { useInput } from "./InputSettings";
import { openSystemSettings } from "../../runtime/client";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const messages = {
  disabled: "仅影响多任务屏幕显示，不改变审批对象。",
  waiting: "切换到“终端”或 iTerm2，选择正在运行工具的标签页。",
  accessibility: "请为 Studio 开启辅助功能，然后切换到终端。",
  automation: "请允许 Studio 读取当前终端标签的设备标识。",
  unavailable: "暂时无法识别此标签，请重新选择终端窗口。",
  following: "已识别前台终端。仅在匹配到一个会话时高亮。",
};
type Status = { status: keyof typeof messages; canAuthorize: boolean };
export function TerminalFocus() {
  const { settings } = useInput();
  const trusted = settings?.terminalAccessibility;
  const [state, update] = useState<Status>();
  const [failed, error] = useState(false);
  useEffect(() => {
    let live = true;
    const pending = listen<Status>("studio-terminal-status", ({ payload }) => {
      if (live) update(payload);
    });
    void pending
      .then(() => invoke<Status>("terminal_control", { action: "get" }))
      .then((value) => {
        if (live) update((current) => current ?? value);
      })
      .catch(() => {
        if (live) error(true);
      });
    return () => {
      live = false;
      void pending.then((stop) => stop()).catch(() => {});
    };
  }, []);
  async function action(kind: "enable" | "disable" | "authorize") {
    error(false);
    try {
      if (kind === "authorize" && !trusted) {
        await openSystemSettings("terminalAccessibility");
        return;
      }
      await invoke("terminal_control", { action: kind });
      // Refresh the authorization button too when returning from System Settings.
      const next = await invoke<Status>("terminal_control", { action: "get" });
      update(next);
    } catch {
      error(true);
    }
  }
  if (!state && !failed) return null;
  return (
    <div className="approval-card control-stack">
      <label className="voice-check">
        <input
          type="checkbox"
          disabled={!state}
          checked={!!state && state.status !== "disabled"}
          onChange={(e) => void action(e.target.checked ? "enable" : "disable")}
        />
        跟随前台终端高亮任务
      </label>
      <p className="field-hint">
        {failed
          ? "请在 macOS 版 Studio 中设置终端高亮。"
          : state &&
            (state.status === "accessibility" && trusted
              ? "Studio 辅助功能已授权，请切换到终端。"
              : messages[state.status])}
      </p>
      {state?.canAuthorize && (
        <button
          className="secondary-button"
          onClick={() => void action("authorize")}
        >
          {trusted ? "请求终端自动化权限" : "拖拽授权终端高亮"}
        </button>
      )}
    </div>
  );
}
