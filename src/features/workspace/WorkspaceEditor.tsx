import type { ReactNode } from "react";
import { StudioIcon } from "../../components/StudioIcon";
import type { ClientView } from "../../runtime/types";
import { KeymapPanel } from "../keymap/KeymapPanel";
import { LeverPanel } from "../lever/LeverPanel";
import { OledPanel } from "../oled/OledPanel";
import { ModeControls, hasControls } from "../settings/DeviceControls";
import { SettingsPanel } from "../settings/SettingsPanel";
import { DevicePicker } from "../system/DeviceDiscovery";
import { KeyboardCanvas } from "./KeyboardCanvas";
import { SupportButton, InspectorPreview } from "./StudioControls";
import { describeSelection, draftSummary } from "./model";
import type { Navigation } from "./useNavigation";
import type { WorkspaceController } from "./useWorkspace";

type EditorProps = {
  runtime: ClientView;
  navigation: Navigation;
  controller: WorkspaceController;
  onSubmitted: (id: string) => void;
};

function editor(
  { runtime, navigation, controller, onSubmitted }: EditorProps,
  caption: string,
) {
  const {
    part,
    mode,
    selectedKey,
    openSheet,
    selection: { device, selectedId },
  } = navigation;
  if (!device || (part === "mode" && !hasControls({ device, runtime }))) {
    return (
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
            <button className="text-button" onClick={() => openSheet("device")}>
              查看连接与后台
            </button>
            {runtime.error?.message && <p>{runtime.error.message}</p>}
          </div>
        )}
      </>
    );
  }
  // Inspector remounting is scoped by keyboard, part, mode and key in the parent.
  const props = { device, runtime, controller };
  switch (part) {
    case "keymap":
      return <KeymapPanel {...props} selection={{ mode, key: selectedKey }} />;
    case "lever":
      return <LeverPanel {...props} />;
    case "settings":
      return <SettingsPanel {...props} selectedMode={mode} />;
    case "oled":
      return (
        <OledPanel {...props} initialMode={mode} onSubmitted={onSubmitted} />
      );
    case "mode":
      return (
        <ModeControls
          key={runtime.generation + ":" + device.information?.connectionId}
          mode={mode}
          device={device}
          runtime={runtime}
        />
      );
  }
}

export function WorkspaceEditor({
  runtime,
  navigation,
  controller,
  onSubmitted,
  cancelButton,
}: EditorProps & { cancelButton: ReactNode }) {
  const {
    part,
    mode,
    selectedKey,
    selectPart,
    setMode,
    sheet,
    openSheet,
    destination,
    selection,
  } = navigation;
  const { online, ready, devices, device, selectedId, selectDevice, pending } =
    selection;
  const deviceId = device?.deviceId ?? "";
  const { caption, title, icon, label, hint } = describeSelection(
    controller.workspace,
    deviceId,
    mode,
    selectedKey,
    part,
  );
  const { dirty, unchecked } = draftSummary(controller.workspace, deviceId);
  return (
    <>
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
          <p className="inspector-hint">{hint}</p>
          <div
            className="inspector-scroll"
            key={[deviceId, mode, part, selectedKey].join(":")}
          >
            <DevicePicker
              devices={devices}
              selectedId={selectedId}
              onSelect={selectDevice}
            />
            {editor({ runtime, navigation, controller, onSubmitted }, caption)}
          </div>
        </aside>
      </main>
      <SupportButton open={() => void destination("support")} />
      <footer className="studio-statusbar">
        <span className="selection-status">
          <StudioIcon name={icon} size={13} />
          {label} · Mode {mode + 1}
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
    </>
  );
}
