import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { clear as clearClipboard } from "@tauri-apps/plugin-clipboard-manager";
import { platform } from "../../platform";
import { StudioIcon } from "../../components/StudioIcon";
import {
  deviceControl,
  describeError,
  reconnectRuntime,
} from "../../runtime/client";
import { cancelReads } from "../../runtime/reads";
import type { ClientView } from "../../runtime/types";
import { hasControls } from "../settings/DeviceControls";
import { voiceStatus } from "../voice/VoicePanel";
import { AhaTypeControl } from "./StudioControls";
import { leverLabel, leverPositionLabel } from "./model";
import type { Navigation } from "./useNavigation";

export function WorkspaceToolbar({
  runtime,
  navigation,
  updateAvailable,
  onError: setError,
}: {
  runtime: ClientView;
  navigation: Navigation;
  updateAvailable: boolean;
  onError: (error: string | null) => void;
}) {
  const { openSheet, closeSheet, sheet, destination, island, selection } =
    navigation;
  const { online, ready, device, busy } = selection;
  const [reconnecting, setReconnecting] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (sheet && menu.current) menu.current.open = false;
  }, [sheet]);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current && !menu.current.contains(event.target as Node))
        menu.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const voiceView = platform.voice && runtime.inspection?.snapshot.voice;
  const voice = online && voiceView ? voiceStatus(voiceView) : "未连接";
  async function reconnect(keyboard = false) {
    setReconnecting(true);
    setError(null);
    try {
      if (keyboard && device?.information)
        await deviceControl(
          runtime.generation,
          device.deviceId,
          device.information.connectionId,
          { action: "reconnect" },
        );
      else await reconnectRuntime();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setReconnecting(false);
    }
  }
  return (
    <header className="studio-toolbar">
      <button
        className="studio-brand"
        onClick={closeSheet}
        aria-label="AhaKey Studio 首页"
      >
        AhaKey Studio
      </button>
      <div className="toolbar-metrics">
        <button
          className="toolbar-metric connection-metric"
          onClick={() => openSheet("device")}
          aria-label="设备信息"
        >
          <small>设备</small>
          <strong title={ready ? device?.name : undefined}>
            <i className={"status-dot " + (ready ? "green" : "offline")} />
            <span>{ready ? device?.name : "未连接"}</span>
          </strong>
        </button>
        <div className="toolbar-metric">
          <small>电量</small>
          <strong>
            <i className="status-dot blue" />
            {ready && device?.batteryPercent != null
              ? device?.batteryPercent + "%"
              : "—"}
          </strong>
        </div>
        <button
          className="toolbar-metric lever-metric"
          onClick={() => openSheet("device")}
        >
          <small>拨杆</small>
          <strong
            title={leverLabel(
              ready && device?.information?.lever ? device.lever : null,
            )}
          >
            <i className="status-dot purple" />
            {leverPositionLabel(ready ? device?.leverPosition : null)}
          </strong>
        </button>
      </div>
      <div className="toolbar-spacer" />
      {platform.voice && (
        <AhaTypeControl
          runtime={runtime}
          open={() => openSheet("ahatype")}
          onError={setError}
        />
      )}
      <button
        className="toolbar-service voice-status"
        aria-label={!platform.voice ? "运行状态" : "语音输入，" + voice}
        title={!platform.voice ? "系统与设备" : "语音输入 · " + voice}
        onClick={() => openSheet(!platform.voice ? "system" : "voice")}
      >
        <i className={"status-dot " + (online ? "green" : "orange")} />
        <span>
          <strong>
            {online &&
            voiceView &&
            ["recording", "finalizing", "processing", "inserting"].includes(
              voiceView.status,
            )
              ? voice
              : online
                ? "键盘控制中"
                : "等待 Runtime"}
          </strong>
          <small>
            {online
              ? ready
                ? "Runtime 运行中，键盘已连接"
                : "Runtime 运行中，等待键盘…"
              : "后台服务未连接"}
          </small>
        </span>
      </button>
      <nav className="toolbar-actions" aria-label="工作空间">
        <button
          className="icon-button"
          aria-label="语言与地区"
          title="语言与地区"
          onClick={() => void destination("language")}
        >
          <StudioIcon name="globe" size={15} />
          <StudioIcon name="arrow" size={10} />
        </button>
        <details
          className="more-menu"
          ref={menu}
          onKeyDown={(event) => {
            if (event.key === "Escape" && menu.current) {
              menu.current.open = false;
              menu.current.querySelector("summary")?.focus();
            }
          }}
        >
          <summary className="icon-button" aria-label="更多菜单" title="更多">
            <StudioIcon name="more" size={15} />
            <StudioIcon name="arrow" size={10} />
          </summary>
          <div
            className="menu-popover"
            onClick={(event) => {
              if (
                menu.current &&
                event.target instanceof Element &&
                event.target.closest("button")
              )
                menu.current.open = false;
            }}
          >
            <button onClick={() => openSheet("device")}>
              设备信息
              <StudioIcon name="info" size={16} />
            </button>
            {island.enabled !== null && (
              <button
                onClick={() => {
                  void island.toggle();
                }}
              >
                {island.enabled ? "关闭灵动岛" : "开启灵动岛"}
              </button>
            )}
            <button onClick={() => openSheet("hooks")}>AI 联动与审批</button>
            <button
              onClick={() => {
                void clearClipboard().catch(() => setError("无法清空剪贴板。"));
              }}
            >
              清空剪贴板
            </button>
            {device && hasControls({ device, runtime }) && (
              <button
                disabled={reconnecting || busy}
                onClick={() => {
                  void reconnect(true);
                }}
              >
                重新连接设备
              </button>
            )}
            {device && hasControls({ device, runtime }) && (
              <button onClick={() => openSheet("restore")}>恢复出厂设置</button>
            )}
            {platform.firmware && (
              <button onClick={() => openSheet("firmware")}>固件升级</button>
            )}
            <hr />
            {platform.voice && (
              <button onClick={() => openSheet("voice")}>语音输入</button>
            )}
            <button onClick={() => openSheet("ahatype")}>AhaType 账户</button>
            <button
              disabled={reconnecting}
              onClick={() => {
                void reconnect();
              }}
            >
              重新连接 Runtime
              <StudioIcon name="refresh" size={16} />
            </button>
            <button onClick={() => openSheet("help")}>
              帮助中心
              <StudioIcon name="help" size={16} />
            </button>
            <button onClick={() => openSheet("about")}>
              关于 AhaKey Studio{" "}
              <span>
                {platform.aboutLabel ??
                  (updateAvailable ? "有新版本" : "检查更新")}
              </span>
            </button>
            <button
              onClick={() => {
                void cancelReads()
                  .then(() => getCurrentWindow().hide())
                  .catch(() => setError("无法隐藏窗口。"));
              }}
            >
              隐藏到后台
            </button>
          </div>
        </details>
      </nav>
    </header>
  );
}
