import { platform, InputProvider, FirmwarePanel } from "../../platform";
import type { ReactNode } from "react";
import { Dialog } from "../../components/Dialog";
import type { ClientView } from "../../runtime/types";
import { AhaTypePanel } from "../ahatype/AhaTypePanel";
import { DeviceDetails } from "../devices/DeviceDetails";
import { HookCenter } from "../hooks/HookCenter";
import { hasControls, RestoreControl } from "../settings/DeviceControls";
import { SetupGuide } from "../setup/SetupGuide";
import { SystemPanel } from "../system/SystemPanel";
import { Tasks } from "../tasks/TaskList";
import { VoiceHandoff } from "../voice/VoiceHandoff";
import { VoicePanel } from "../voice/VoicePanel";
import { HelpPanel } from "./HelpPanel";
import { sheetTitles, type Navigation, type Sheet } from "./useNavigation";
import type { WorkspaceController } from "./useWorkspace";

type SheetProps = {
  runtime: ClientView;
  navigation: Navigation;
  controller: WorkspaceController;
  about: ReactNode;
  cancelButton: ReactNode;
};

function content(
  sheet: Sheet,
  { navigation, controller, runtime, about }: SheetProps,
) {
  const { selection, closeSheet } = navigation;
  const { device } = selection;
  const deviceKey = [runtime.generation, device?.deviceId].join(":");
  const connectionKey = [deviceKey, device?.information?.connectionId].join(
    ":",
  );
  switch (sheet) {
    case "device":
      return (
        <DeviceDetails
          key={deviceKey}
          selection={selection}
          runtime={runtime}
        />
      );
    case "system":
      return <SystemPanel runtime={runtime} />;
    case "tasks":
      return <Tasks runtime={runtime} controller={controller} />;
    case "help":
      return <HelpPanel />;
    case "welcome":
      return <SetupGuide runtime={runtime} onClose={closeSheet} />;
    case "ahatype":
      return <AhaTypePanel key={runtime.generation} runtime={runtime} />;
    case "hooks":
      return <HookCenter key={deviceKey} runtime={runtime} device={device} />;
    case "voice":
      if (!platform.voice) return null;
      return (
        <>
          {!platform.localWhisper &&
            device &&
            runtime.inspection?.methods.includes("voice.handoff") && (
              <VoiceHandoff
                key={connectionKey}
                runtime={runtime}
                device={device}
              />
            )}
          <VoicePanel key={runtime.generation} runtime={runtime} />
        </>
      );
    case "restore":
      return device && hasControls({ device, runtime }) ? (
        <RestoreControl key={connectionKey} device={device} runtime={runtime} />
      ) : (
        <p>请先连接键盘，再读取恢复状态。</p>
      );
    case "firmware":
      return (
        platform.firmware && (
          <FirmwarePanel
            version={device?.information?.firmware.version}
            hardware={device?.information?.firmware.hardwareRevision}
          />
        )
      );
    case "about":
      return about;
  }
}

const sheetStyles: Partial<Record<Sheet, string>> = {
  device: "device-sheet",
  help: "help-sheet",
  about: "compact-sheet",
  firmware: "compact-sheet",
};

export function WorkspaceSheet(props: SheetProps) {
  const {
    runtime,
    navigation: { sheet, closeSheet },
    cancelButton,
  } = props;
  if (!sheet) return null;
  return (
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
        className={"studio-sheet " + (sheetStyles[sheet] ?? "")}
        onClose={closeSheet}
        actions={
          <>
            {cancelButton}
            <button className="secondary-button" onClick={closeSheet}>
              {sheet === "welcome" ? "关闭引导" : "完成"}
            </button>
          </>
        }
      >
        {content(sheet, props)}
      </Dialog>
    </InputProvider>
  );
}
