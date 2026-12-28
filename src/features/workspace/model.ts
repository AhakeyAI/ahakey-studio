import type { IconName } from "../../components/StudioIcon";
import type { Workspace } from "./state";
import { keyId } from "../keymap/model";
import { descriptionId } from "../settings/model";

export const modeNames = ["Claude", "GrokBuild", "Codex", "custom"] as const;
export type CanvasPart = "keymap" | "settings" | "oled" | "lever" | "mode";
export function leverLabel(value: string | null | undefined) {
  return (
    (
      {
        automatic: "自动批准",
        manual: "手动批准",
        disabled: "不执行",
        shortcut: "快捷键",
        macro: "宏",
      } as Record<string, string>
    )[value ?? ""] ?? "未核对绑定"
  );
}
export function leverPositionLabel(value: number | null | undefined) {
  return value === 0 ? "上档" : value === 1 ? "下档" : "档位未知";
}
export const keyIcons: IconName[] = [
  "microphone",
  "check",
  "close",
  "backspace",
];
export const artwork = [
  "/DefaultOLED/claude-heart-transparent.gif",
  "/DefaultOLED/cursor.gif",
  "/DefaultOLED/codex.gif",
];

export function keyCaption(
  workspace: Workspace,
  id: string,
  mode: number,
  index: number,
) {
  const description =
    workspace.devices[id]?.keys[keyId(mode, index)]?.description ??
    workspace.settingsDrafts[id]?.fields[descriptionId(mode, index)]?.value;
  return typeof description === "string" && description.trim()
    ? description
    : [
        "Record",
        mode === 0 ? "Yes" : "Accept",
        mode === 0 ? "No" : "Reject",
        "Backspace",
      ][index];
}

const parts = {
  keymap: {
    icon: "keyboard",
    title: "按键",
    hint: "键盘切换模式时，LCD 会先短暂显示这里的描述，然后回到模式动图。",
  },
  settings: {
    icon: "light",
    title: "灯条与亮度",
    hint: "亮度为整机设置，四个模式共用。",
  },
  oled: {
    icon: "screen",
    title: "LCD 屏幕",
    hint: "选择模式动图，预览并管理不同工作状态下的屏幕画面。",
  },
  lever: {
    icon: "settings",
    title: "实体拨杆",
    hint: "拨杆档位由键盘实时上报，切换实体拨杆可查看变化。",
  },
  mode: {
    icon: "power",
    title: "模式与待机",
    hint: "短按实体 Mode 键切换模式。双击左侧模式名称可重命名。",
  },
} as const satisfies Record<
  CanvasPart,
  { icon: IconName; title: string; hint: string }
>;

export function describeSelection(
  workspace: Workspace,
  id: string,
  mode: number,
  selectedKey: number,
  part: CanvasPart,
) {
  const caption = keyCaption(workspace, id, mode, selectedKey);
  const { title, hint, icon } = parts[part];
  const label = part === "keymap" ? "Key " + (selectedKey + 1) : title;
  return {
    label,
    caption,
    title: part === "keymap" ? label + " · " + caption : title,
    hint,
    icon: part === "keymap" ? keyIcons[selectedKey] : icon,
  };
}

export function draftSummary(workspace: Workspace, id: string) {
  const keys = Object.values(workspace.devices[id]?.keys ?? {});
  const fields = Object.values(workspace.settingsDrafts[id]?.fields ?? {});
  const slots = Object.values(workspace.screenDrafts[id]?.slots ?? {});
  return {
    dirty:
      keys.filter((k) => k.dirty).length +
      fields.filter((f) => f.dirty).length +
      slots.filter((s) => s.dirty).length +
      Number(!!workspace.leverDrafts[id]?.dirty),
    unchecked:
      modeNames.length * keyIcons.length -
      keys.filter((k) => k.baseline).length,
  };
}
