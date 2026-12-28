import { InputProvider } from "./platform/macos/InputSettings";
import { platform, useUpdates } from "./platform";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FirmwarePanel } from "./platform/macos/FirmwarePanel";
import { VoiceHandoff } from "./features/voice/VoiceHandoff";
import { HookCenter } from "./features/hooks/HookCenter";
import {
  ModeControls,
  RenameControl,
  RestoreControl,
  hasControls,
} from "./features/settings/DeviceControls";
import { HookDirectory } from "./features/hooks/ToolConnection";
import { useIsland } from "./platform/macos/useIsland";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import { SettingsPanel } from "./features/settings/SettingsPanel";
import { LeverPanel } from "./features/lever/LeverPanel";
import { LeverFacts } from "./features/system/LeverFacts";
import {
  DeviceDiscovery,
  DevicePicker,
} from "./features/system/DeviceDiscovery";
import { DeviceFacts } from "./features/system/DeviceFacts";
import { SystemPanel } from "./features/system/SystemPanel";
import { OperationDialog } from "./features/tasks/OperationDialog";
import { ServicePanel } from "./components/ServicePanel";
import { Dialog } from "./components/Dialog";
import { StudioIcon, type IconName } from "./components/StudioIcon";
import { clear as clearClipboard } from "@tauri-apps/plugin-clipboard-manager";
import { OledPanel } from "./features/oled/OledPanel";
import { Tasks } from "./features/tasks/TaskList";
import {
  KeyboardCanvas,
  leverLabel,
  leverPositionLabel,
  modeNames,
  keyCaption,
  keyIcons,
  type CanvasPart,
} from "./features/workspace/KeyboardCanvas";
import { HelpPanel } from "./features/workspace/HelpPanel";
import {
  describeError,
  initialView,
  deviceControl,
  reconnectRuntime,
  openSystemSettings,
  setDeviceConnection,
  watchRuntime,
} from "./runtime/client";
import type { ClientView, Device } from "./runtime/types";
import { KeymapPanel } from "./features/keymap/KeymapPanel";
import { useWorkspace } from "./features/workspace/useWorkspace";
import { VoicePanel, voiceStatus } from "./features/voice/VoicePanel";
import {
  SetupGuide,
  needsSetup,
  rememberSetup,
} from "./features/setup/SetupGuide";
import { canCancelRead, cancelReads, subscribeReads } from "./runtime/reads";
import { watchWindowClose } from "./runtime/window";
import { AhaTypePanel } from "./features/ahatype/AhaTypePanel";
import {
  AhaTypeControl,
  InspectorPreview,
  SupportButton,
} from "./features/workspace/StudioControls";
import "./App.css";
import "./features/workspace/Workspace.css";

type Sheet =
  | "device"
  | "hooks"
  | "tasks"
  | "system"
  | "help"
  | "welcome"
  | "ahatype"
  | "voice"
  | "restore"
  | "firmware"
  | "about";
const sheetTitles: Record<Sheet, string> = {
  device: "设备信息",
  tasks: "任务记录",
  hooks: "AI 联动与审批",
  system: "权限诊断",
  help: "AhaKey Studio 帮助中心",
  welcome: "开始使用 AhaKey",
  voice: "语音输入",
  ahatype: "AhaType",
  restore: "恢复出厂设置",
  firmware: "固件升级",
  about: "关于 AhaKey Studio",
};
const partIcons: Record<CanvasPart, IconName> = {
  keymap: "keyboard",
  settings: "light",
  oled: "screen",
  lever: "settings",
  mode: "power",
};

function DeviceDetails({
  device,
  runtime,
  selectedId,
  onSelect,
}: {
  device?: Device;
  runtime: ClientView;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = runtime.status === "connected";
  const ready = online && device?.connectionState === "ready";
  const running = runtime.inspection?.snapshot.operations.some(
    (op) =>
      op.deviceId === device?.deviceId &&
      ["accepted", "running"].includes(op.status),
  );
  async function toggle() {
    if (!device) return;
    setBusy(true);
    setError(null);
    try {
      await setDeviceConnection(
        runtime.generation,
        device.deviceId,
        device.connectionState === "disconnected",
      );
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <DevicePicker
        devices={runtime.inspection?.snapshot.devices ?? []}
        selectedId={selectedId}
        onSelect={onSelect}
        label="选择键盘"
      />
      <div className="device-summary">
        <StudioIcon name="keyboard" size={22} />
        <strong>{device?.name ?? "未读取设备名"}</strong>
        <span>
          {ready && device.batteryPercent != null
            ? device.batteryPercent + "%"
            : "电量未读取"}
          <small>{ready ? "已连接" : "未连接"}</small>
        </span>
      </div>
      <div className="directory-heading">
        <h3>蓝牙连接</h3>
        <i className={"status-dot " + (ready ? "green" : "gray")} />
        {ready ? "已连接" : "未连接"}
      </div>
      <DeviceDiscovery runtime={runtime} />
      {device && hasControls({ device, runtime }) && (
        <RenameControl
          key={device.information?.connectionId}
          device={device}
          runtime={runtime}
        />
      )}
      <HookDirectory runtime={runtime} />
      <div className="directory-heading">
        <h3>高级调试工具</h3>
      </div>
      <section className="system-card">
        <div className="section-heading">
          <h2>{device?.name ?? "等待键盘连接"}</h2>
          <span
            className={`badge ${online && device?.connectionState === "ready" ? "positive" : ""}`}
          >
            {online && device?.connectionState === "ready"
              ? "已连接"
              : "未就绪"}
          </span>
        </div>
        <dl className="device-details">
          <div>
            <dt>电量</dt>
            <dd>
              {ready && device?.batteryPercent != null
                ? `${device.batteryPercent}%`
                : "未知"}
            </dd>
          </div>
          <div>
            <dt>键盘当前模式</dt>
            <dd>
              {ready && device?.workMode != null
                ? `${modeNames[device.workMode] ?? "模式"}，Mode ${device.workMode + 1}`
                : "未知"}
            </dd>
          </div>
          <div>
            <dt>拨杆位置</dt>
            <dd>{leverPositionLabel(ready ? device?.leverPosition : null)}</dd>
          </div>
          <div>
            <dt>当前绑定</dt>
            <dd>
              {leverLabel(
                ready && device?.information?.lever ? device.lever : null,
              )}
            </dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{online ? runtime.inspection?.runtimeVersion : "未连接"}</dd>
          </div>
        </dl>
        <DeviceFacts information={ready ? device?.information : null} />
        {online &&
          device?.manualConnectionRequired &&
          device.connectionState === "disconnected" && (
            <p className="inline-notice" role="status">
              已暂停自动重连。请在系统蓝牙设置中确认键盘已配对，再点“连接设备”。
            </p>
          )}
        {device ? (
          <details className="secondary-details">
            <summary>设备标识</summary>
            <p>{device.deviceId}</p>
          </details>
        ) : null}
        <LeverFacts
          key={`${runtime.generation}:${device?.deviceId}:${device?.information?.connectionId}`}
          device={device}
          runtime={runtime}
        />
        {device ? (
          <button
            className="secondary-button"
            disabled={!online || busy || running}
            onClick={() => void toggle()}
          >
            {busy
              ? "处理中…"
              : device.connectionState === "disconnected"
                ? "连接设备"
                : "断开设备"}
          </button>
        ) : (
          <p>开启键盘与蓝牙，等待连接。</p>
        )}
        {error ? (
          <p className="inline-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
      <ServicePanel />
    </>
  );
}

export default function App() {
  const updates = useUpdates();
  const [runtime, setRuntime] = useState<ClientView>(initialView);
  const [part, setPart] = useState<CanvasPart>("keymap");
  const [mode, setMode] = useState(0);
  const [selectedKey, setSelectedKey] = useState(0);
  const [selectedId, setSelectedId] = useState(() => {
    try {
      return localStorage.getItem("ahakey.studio.selected-device.v1") ?? "";
    } catch {
      return "";
    }
  });
  const [sheet, setSheet] = useState<Sheet | null>(() =>
    needsSetup() ? "welcome" : null,
  );
  const [focusedOperation, setFocusedOperation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => watchRuntime(setRuntime), []);
  useEffect(watchWindowClose, []);
  const reading = useSyncExternalStore(subscribeReads, canCancelRead);
  const stopReading = () =>
    void cancelReads().catch(() => setError("取消读取失败，请检查后台连接。"));
  const cancelButton = reading ? (
    <button className="secondary-button" onClick={stopReading}>
      取消读取
    </button>
  ) : null;
  useEffect(() => {
    const open = () => setSheet("ahatype");
    window.addEventListener("ahakey-open-ahatype", open);
    return () => window.removeEventListener("ahakey-open-ahatype", open);
  }, []);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current && !menu.current.contains(event.target as Node))
        menu.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const controller = useWorkspace(runtime);
  const devices = runtime.inspection?.snapshot.devices ?? [];
  const operations = runtime.inspection?.snapshot.operations ?? [];
  const device = selectedId
    ? devices.find((item) => item.deviceId === selectedId)
    : devices[0];
  function selectDevice(id: string) {
    setSelectedId(id);
    try {
      localStorage.setItem("ahakey.studio.selected-device.v1", id);
    } catch {
      setError("已切换键盘，但无法记住这次选择，请检查本地存储空间。");
    }
  }
  useEffect(() => {
    if (!selectedId && device) selectDevice(device.deviceId);
  }, [selectedId, device?.deviceId]);
  const online = runtime.status === "connected";
  const ready = online && device?.connectionState === "ready";
  const deviceId = device?.deviceId;
  useLayoutEffect(
    () => () => {
      void cancelReads().catch(() => {});
    },
    [deviceId, mode, part, selectedKey, sheet, runtime.generation],
  );
  const hardwareMode = device?.workMode;
  const island = useIsland(
    platform.island,
    selectedId || deviceId || "",
    (target) => {
      if (target === "lever") {
        setSheet(null);
        selectPart("lever");
      } else openSheet(target);
    },
    setError,
  );
  useEffect(() => {
    if (
      ready &&
      hardwareMode != null &&
      Number.isInteger(hardwareMode) &&
      hardwareMode >= 0 &&
      hardwareMode < modeNames.length
    ) {
      setMode(hardwareMode);
    }
    // Follow actual mode changes and reconnections, not battery/lever updates.
    // Manual tab selection remains available between hardware mode changes.
  }, [ready, deviceId, hardwareMode, runtime.generation]);

  const dirty =
    Object.values(
      controller.workspace.devices[device?.deviceId ?? ""]?.keys ?? {},
    ).filter((key) => key.dirty).length +
    Object.values(
      controller.workspace.settingsDrafts[device?.deviceId ?? ""]?.fields ?? {},
    ).filter((field) => field.dirty).length +
    (controller.workspace.leverDrafts[device?.deviceId ?? ""]?.dirty ? 1 : 0) +
    Object.values(
      controller.workspace.screenDrafts[device?.deviceId ?? ""]?.slots ?? {},
    ).filter((slot) => slot.dirty).length;
  const pending = operations.filter((op) =>
    ["accepted", "running"].includes(op.status),
  ).length;
  const caption = keyCaption(
    controller.workspace,
    deviceId ?? "",
    mode,
    selectedKey,
  );
  const icon = part === "keymap" ? keyIcons[selectedKey] : partIcons[part];
  const title =
    part === "keymap"
      ? "Key " + (selectedKey + 1) + " · " + caption
      : {
          settings: "灯条与亮度",
          oled: "LCD 屏幕",
          mode: "模式与待机",
          lever: "实体拨杆",
        }[part];
  const hints = {
    keymap: "键盘切换模式时，LCD 会先短暂显示这里的描述，然后回到模式动图。",
    oled: "选择模式动图，预览并管理不同工作状态下的屏幕画面。",
    settings: "亮度为整机设置，四个模式共用。",
    lever: "拨杆档位由键盘实时上报，切换实体拨杆可查看变化。",
    mode: "短按实体 Mode 键切换模式。双击左侧模式名称可重命名。",
  };
  const voiceView = platform.voice && runtime.inspection?.snapshot.voice;
  const voice = online && voiceView ? voiceStatus(voiceView) : "未连接";
  const unchecked =
    16 -
    Object.values(
      controller.workspace.devices[deviceId ?? ""]?.keys ?? {},
    ).filter((key) => key.baseline).length;
  async function destination(target: "community" | "support" | "language") {
    if (!platform.nativeSettings) {
      if (target === "language") return openSheet("system");
      window.open(
        target === "community"
          ? "https://github.com/AhakeyAI"
          : "https://work.weixin.qq.com/kfid/kfc00ca7ee781639e5d",
        "_blank",
        "noopener,noreferrer",
      );
      return;
    }
    try {
      await openSystemSettings(target);
    } catch (cause) {
      setError(describeError(cause));
    }
  }
  function openSheet(next: Sheet) {
    if (menu.current) menu.current.open = false;
    setSheet(next);
  }
  function selectPart(next: CanvasPart, index?: number) {
    setPart(next);
    if (index !== undefined) setSelectedKey(index);
  }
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
    <div className="studio-shell">
      <div className="studio-titlebar" data-tauri-drag-region>
        {!isTauri() && (
          <span aria-hidden="true" className="window-controls">
            <i />
            <i />
            <i />
          </span>
        )}
        <span data-tauri-drag-region>AhaKey Studio</span>
      </div>
      <header className="studio-toolbar">
        <button
          className="studio-brand"
          onClick={() => {
            if (sheet === "welcome") rememberSetup();
            setSheet(null);
          }}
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
            <strong title={ready ? device.name : undefined}>
              <i className={"status-dot " + (ready ? "green" : "offline")} />
              <span>{ready ? device.name : "未连接"}</span>
            </strong>
          </button>
          <div className="toolbar-metric">
            <small>电量</small>
            <strong>
              <i className="status-dot blue" />
              {ready && device.batteryPercent != null
                ? device.batteryPercent + "%"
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
                ready && device.information?.lever ? device.lever : null,
              )}
            >
              <i className="status-dot purple" />
              {leverPositionLabel(ready ? device.leverPosition : null)}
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
              status &&
              ["recording", "finalizing", "processing", "inserting"].includes(
                status,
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
            <div className="menu-popover">
              <button onClick={() => openSheet("device")}>
                设备信息
                <StudioIcon name="info" size={16} />
              </button>
              {island.enabled !== null && (
                <button
                  onClick={() => {
                    if (menu.current) menu.current.open = false;
                    void island.toggle();
                  }}
                >
                  {island.enabled ? "关闭灵动岛" : "开启灵动岛"}
                </button>
              )}
              <button onClick={() => openSheet("hooks")}>AI 联动与审批</button>
              <button
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                  void clearClipboard().catch(() =>
                    setError("无法清空剪贴板。"),
                  );
                }}
              >
                清空剪贴板
              </button>
              {device && hasControls({ device, runtime }) && (
                <button
                  disabled={
                    reconnecting ||
                    operations.some(
                      (o) =>
                        o.deviceId === device.deviceId &&
                        ["accepted", "running"].includes(o.status),
                    )
                  }
                  onClick={() => {
                    if (menu.current) menu.current.open = false;
                    void reconnect(true);
                  }}
                >
                  重新连接设备
                </button>
              )}
              {device && hasControls({ device, runtime }) && (
                <button onClick={() => openSheet("restore")}>
                  恢复出厂设置
                </button>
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
                  if (menu.current) menu.current.open = false;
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
                    (updates.latest ? "有新版本" : "检查更新")}
                </span>
              </button>
              <button
                onClick={() => {
                  if (menu.current) menu.current.open = false;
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
      {error || controller.storageError ? (
        <div className="global-notice inline-error" role="alert">
          {error ?? controller.storageError}
        </div>
      ) : null}
      {!online && runtime.inspection ? (
        <p className="global-notice freshness">
          以下为上次连接的记录；设备恢复连接后自动更新。
        </p>
      ) : null}
      {online &&
        runtime.inspection?.snapshot.hooks?.approvals.some(
          (a) => a.decision === "pending",
        ) && (
          <button
            className="approval-notice"
            onClick={() => openSheet("hooks")}
          >
            AI 工具正在等待确认 · 查看审批请求
          </button>
        )}
      <main className="studio-workspace">
        <KeyboardCanvas
          device={device}
          workspace={controller.workspace}
          mode={mode}
          selectedKey={selectedKey}
          part={part}
          online={online}
          onMode={setMode}
          onSelect={selectPart}
        />
        <aside className="studio-inspector" aria-label="配置检查器">
          <div className="inspector-title">
            <StudioIcon name={icon} size={23} />
            <h2 title={title}>{title}</h2>
            {!sheet && cancelButton}
            <button
              className="icon-button"
              aria-label="配置帮助"
              onClick={() => openSheet("help")}
            >
              <StudioIcon name="help" size={15} />
            </button>
          </div>
          <p className="inspector-hint">{hints[part]}</p>
          <div
            className="inspector-scroll"
            key={[deviceId, mode, part, selectedKey].join(":")}
          >
            <DevicePicker
              devices={devices}
              selectedId={selectedId || device?.deviceId || ""}
              onSelect={selectDevice}
            />
            {device && part === "mode" && hasControls({ device, runtime }) ? (
              <ModeControls
                key={
                  runtime.generation + ":" + device.information?.connectionId
                }
                mode={mode}
                device={device}
                runtime={runtime}
              />
            ) : device && part !== "mode" ? (
              <>
                {part === "keymap" ? (
                  <KeymapPanel
                    key={`${device.deviceId}:${mode}:${selectedKey}`}
                    device={device}
                    runtime={runtime}
                    controller={controller}
                    selection={{ mode, key: selectedKey }}
                  />
                ) : null}
                {part === "lever" ? (
                  <LeverPanel
                    key={`${device.deviceId}:${mode}`}
                    device={device}
                    runtime={runtime}
                    controller={controller}
                  />
                ) : null}
                {part === "settings" ? (
                  <SettingsPanel
                    key={`${device.deviceId}:${mode}`}
                    device={device}
                    runtime={runtime}
                    controller={controller}
                    selectedMode={mode}
                  />
                ) : null}
                {part === "oled" ? (
                  <OledPanel
                    key={`${device.deviceId}:${mode}`}
                    device={device}
                    runtime={runtime}
                    controller={controller}
                    initialMode={mode}
                    onSubmitted={setFocusedOperation}
                  />
                ) : null}
              </>
            ) : (
              <>
                <InspectorPreview
                  part={part}
                  mode={mode}
                  selectedKey={selectedKey}
                  caption={caption}
                  runtime={runtime}
                  device={device}
                />
                {!device && (
                  <div className="inspector-empty">
                    <h3>{selectedId ? "等待所选键盘" : "连接你的 AhaKey"}</h3>
                    <button
                      className="text-button"
                      onClick={() => openSheet("device")}
                    >
                      查看连接与后台
                    </button>
                    {runtime.error?.message && <p>{runtime.error.message}</p>}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </main>
      <SupportButton open={() => void destination("support")} />
      <footer className="studio-statusbar">
        <span className="selection-status">
          <StudioIcon name={icon} size={13} />
          {part === "keymap" ? "Key " + (selectedKey + 1) : title} · Mode{" "}
          {mode + 1}
        </span>
        <button
          aria-label={"任务记录" + (pending ? "，" + pending : "")}
          title="任务记录"
          onClick={() => openSheet("tasks")}
        >
          {pending ? pending + " 个任务执行中" : "未同步改动 " + dirty}
          {unchecked > 0 ? " · " + unchecked + " 键待核对" : ""}
        </button>
        <button
          className="guide-link"
          aria-label="新手引导"
          title="新手引导"
          onClick={() => openSheet("welcome")}
        >
          {ready
            ? "修改会先保存在本地，确认后写入键盘。"
            : "修改会先保存在本地，连接设备后再同步。"}
        </button>
        <div className="statusbar-links">
          <button aria-label="系统与权限" onClick={() => openSheet("system")}>
            权限诊断
          </button>
          <button onClick={() => void destination("community")}>
            开源社区
          </button>
          <button onClick={() => openSheet("help")}>帮助中心</button>
        </div>
      </footer>
      {sheet ? (
        <InputProvider
          runtime={runtime}
          active={
            platform.inputMonitor &&
            ["system", "welcome", "voice", "hooks"].includes(sheet)
          }
        >
          <Dialog
            key={sheet}
            title={sheetTitles[sheet]}
            className={`studio-sheet ${sheet === "device" ? "device-sheet" : sheet === "help" ? "help-sheet" : sheet === "about" || sheet === "firmware" ? "compact-sheet" : ""}`}
            onClose={() => {
              if (sheet === "welcome") rememberSetup();
              setSheet(null);
            }}
            actions={
              <>
                {cancelButton}
                <button
                  className="secondary-button"
                  onClick={() => {
                    if (sheet === "welcome") rememberSetup();
                    setSheet(null);
                  }}
                >
                  {sheet === "welcome" ? "关闭引导" : "完成"}
                </button>
              </>
            }
          >
            {sheet === "device" ? (
              <DeviceDetails
                key={`${runtime.generation}:${device?.deviceId}`}
                device={device}
                runtime={runtime}
                selectedId={selectedId}
                onSelect={selectDevice}
              />
            ) : null}
            {sheet === "system" ? <SystemPanel runtime={runtime} /> : null}
            {sheet === "tasks" ? (
              <>
                <Tasks runtime={runtime} controller={controller} />
              </>
            ) : null}
            {sheet === "help" ? <HelpPanel /> : null}
            {sheet === "welcome" ? (
              <SetupGuide runtime={runtime} onClose={() => setSheet(null)} />
            ) : null}
            {sheet === "ahatype" ? (
              <AhaTypePanel key={runtime.generation} runtime={runtime} />
            ) : null}
            {sheet === "hooks" && (
              <HookCenter
                key={runtime.generation + ":" + device?.deviceId}
                runtime={runtime}
                device={device}
              />
            )}
            {platform.voice &&
              !platform.localWhisper &&
              sheet === "voice" &&
              device &&
              runtime.inspection?.methods.includes("voice.handoff") && (
                <VoiceHandoff
                  key={
                    runtime.generation +
                    ":" +
                    device.deviceId +
                    ":" +
                    device.information?.connectionId
                  }
                  runtime={runtime}
                  device={device}
                />
              )}
            {platform.voice && sheet === "voice" ? (
              <VoicePanel key={runtime.generation} runtime={runtime} />
            ) : null}
            {sheet === "restore" &&
              (device && hasControls({ device, runtime }) ? (
                <RestoreControl
                  key={
                    runtime.generation +
                    ":" +
                    device.deviceId +
                    ":" +
                    device.information?.connectionId
                  }
                  device={device}
                  runtime={runtime}
                />
              ) : (
                <p>请先连接键盘，再读取恢复状态。</p>
              ))}
            {platform.firmware && sheet === "firmware" ? (
              <FirmwarePanel
                version={device?.information?.firmware.version}
                hardware={device?.information?.firmware.hardwareRevision}
              />
            ) : null}
            {sheet === "about" ? updates.panel : null}
          </Dialog>
        </InputProvider>
      ) : null}
      {focusedOperation ? (
        <OperationDialog
          id={focusedOperation}
          runtime={runtime}
          controller={controller}
          onClose={() => setFocusedOperation(null)}
        />
      ) : null}
    </div>
  );
}
