import { platform, useIsland } from "../../platform";
import { useEffect, useLayoutEffect, useState } from "react";
import { describeError, openSystemSettings } from "../../runtime/client";
import { cancelReads } from "../../runtime/reads";
import type { ClientView } from "../../runtime/types";
import { useDeviceSelection } from "../devices/useDeviceSelection";
import { needsSetup, rememberSetup } from "../setup/SetupGuide";
import { modeNames, type CanvasPart } from "./model";

export const sheetTitles = {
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
export type Sheet = keyof typeof sheetTitles;

export function useNavigation(
  runtime: ClientView,
  onError: (message: string) => void,
) {
  const selection = useDeviceSelection(runtime, onError);
  const { device, ready, selectedId } = selection;
  const [part, setPart] = useState<CanvasPart>("keymap");
  const [mode, setMode] = useState(0);
  const [selectedKey, setSelectedKey] = useState(0);
  const [sheet, setSheet] = useState<Sheet | null>(() =>
    needsSetup() ? "welcome" : null,
  );

  const deviceId = device?.deviceId;
  const connectionId = device?.information?.connectionId;
  const hardwareMode = device?.workMode;
  useEffect(() => {
    // A telemetry refresh must not override a manually selected tab.
    if (
      ready &&
      hardwareMode != null &&
      Number.isInteger(hardwareMode) &&
      hardwareMode >= 0 &&
      hardwareMode < modeNames.length
    ) {
      setMode(hardwareMode);
    }
  }, [ready, deviceId, hardwareMode, connectionId, runtime.generation]);

  // Release reads before the next inspector or dialog begins a new request.
  useLayoutEffect(
    () => () => {
      void cancelReads().catch(() => {});
    },
    [
      deviceId,
      connectionId,
      mode,
      part,
      selectedKey,
      sheet,
      runtime.generation,
    ],
  );

  function selectPart(next: CanvasPart, index?: number) {
    setPart(next);
    if (index !== undefined) setSelectedKey(index);
  }

  function closeSheet() {
    if (sheet === "welcome" && needsSetup()) rememberSetup();
    setSheet(null);
  }
  useEffect(() => {
    const open = () => setSheet("ahatype");
    window.addEventListener("ahakey-open-ahatype", open);
    return () => window.removeEventListener("ahakey-open-ahatype", open);
  }, []);

  const island = useIsland(
    platform.island,
    selectedId,
    (target) => {
      if (target === "lever") {
        setSheet(null);
        selectPart("lever");
      } else setSheet(target);
    },
    onError,
  );

  async function destination(target: "community" | "support" | "language") {
    if (!platform.nativeSettings) {
      if (target === "language") return setSheet("system");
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
      onError(describeError(cause));
    }
  }
  return {
    selection,
    part,
    mode,
    selectedKey,
    setMode,
    selectPart,
    sheet,
    openSheet: (next: Sheet) => setSheet(next),
    closeSheet,
    destination,
    island,
  };
}
export type Navigation = ReturnType<typeof useNavigation>;
