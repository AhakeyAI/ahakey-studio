import { useState } from "react";
import { slotId } from "../oled/screenModel";
import type { Device } from "../../runtime/types";
import type { Workspace } from "../keymap/model";
import { keyId, roleNames } from "../keymap/model";
import { actionLabel } from "../keymap/ActionEditor";
import { descriptionId } from "../settings/model";
import { StudioIcon, type IconName } from "../../components/StudioIcon";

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
const hints = [
  "针对 Claude Code 终端权限菜单：Key2 直接输入 Y（同意），Key3 直接输入 N（拒绝）。",
  "针对 GrokBuild / Cursor：Key2 发 ↵，Key3 发 ⌫（与裸键一致）。",
  "针对 Codex 终端审批：Key2 发送 ↵ 确认，Key3 发送 Esc 取消。",
  "自定义模式，可自由配置所有按键和灯效。",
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

// The SwiftUI canvas uses a 109 × 54 coordinate space for the chassis and hit targets.
function frame(x: number, y: number, w: number, h: number) {
  return {
    left: (x / 109) * 100 + "%",
    top: (y / 54) * 100 + "%",
    width: (w / 109) * 100 + "%",
    height: (h / 54) * 100 + "%",
  };
}

function ModeTabs({
  id,
  mode,
  onMode,
  workspace,
}: {
  id: string;
  mode: number;
  onMode: (mode: number) => void;
  workspace: Workspace;
}) {
  const storageKey = (index: number) =>
    "ahakey.studio.mode.v1." + encodeURIComponent(id) + "." + index;
  const [names, setNames] = useState(() =>
    modeNames.map((name, i) => {
      try {
        return localStorage.getItem(storageKey(i)) || name;
      } catch {
        return name;
      }
    }),
  );
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState(false);
  function save(index: number, raw: string) {
    const name = raw.trim() || modeNames[index];
    setNames(names.map((n, i) => (index === i ? name : n)));
    setEditing(null);
    try {
      localStorage.setItem(storageKey(index), name);
      setError(false);
    } catch {
      setError(true);
    }
  }
  const actions = [1, 2].map(
    (i) => workspace.devices[id]?.keys[keyId(mode, i)]?.action,
  );
  const mapped = actions.some(Boolean);
  return (
    <>
      <div className="canvas-mode-row">
        <h1>Keyboard Mode</h1>
        <div
          className="mode-segments"
          role="tablist"
          aria-label="键盘模式"
          onKeyDown={(event) => {
            if (editing !== null) return;
            if (event.key === "F2") {
              event.preventDefault();
              setEditing(mode);
              return;
            }
            const next =
              event.key === "ArrowRight"
                ? (mode + 1) % 4
                : event.key === "ArrowLeft"
                  ? (mode + 3) % 4
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? 3
                      : null;
            if (next === null) return;
            event.preventDefault();
            onMode(next);
            event.currentTarget
              .querySelectorAll<HTMLButtonElement>("button")
              [next]?.focus();
          }}
        >
          {names.map((name, i) =>
            editing === i ? (
              <input
                key={i}
                aria-label="模式名称"
                maxLength={30}
                defaultValue={name}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => save(i, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Escape") {
                    e.currentTarget.value = name;
                    setEditing(null);
                  }
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            ) : (
              <button
                key={i}
                role="tab"
                aria-label={name}
                title={name + " · 双击或按 F2 重命名"}
                tabIndex={mode === i ? 0 : -1}
                aria-selected={mode === i}
                onClick={() => onMode(i)}
                onDoubleClick={() => setEditing(i)}
              >
                {name}
                {Object.entries(workspace.devices[id]?.keys ?? {}).some(
                  ([key, val]) => key.startsWith(i + ":") && val.dirty,
                ) && <i className="mode-dirty" aria-label="有未写入修改" />}
              </button>
            ),
          )}
        </div>
      </div>
      <p className="mode-hint">
        {error
          ? "无法保存模式名称，请检查本地存储空间。"
          : mapped
            ? "当前配置 · Key2 " +
              actionLabel(actions[0] ?? null) +
              "，Key3 " +
              actionLabel(actions[1] ?? null)
            : hints[mode]}
      </p>
    </>
  );
}

export function KeyboardCanvas({
  device,
  workspace,
  mode,
  selectedKey,
  part,
  online,
  onMode,
  onSelect,
}: {
  device?: Device;
  workspace: Workspace;
  mode: number;
  selectedKey: number;
  part: CanvasPart;
  online: boolean;
  onMode: (mode: number) => void;
  onSelect: (part: CanvasPart, index?: number) => void;
}) {
  const id = device?.deviceId ?? "";
  const position =
    online && device?.connectionState === "ready" ? device.leverPosition : null;
  const slot =
    workspace.screenDrafts[id]?.slots[slotId({ kind: "modeDefault", mode })];
  const preview = slot?.dirty ? slot.thumbnail : artwork[mode];
  return (
    <section className="canvas-pane" aria-label="键盘配置画布">
      <div className="keyboard-stage">
        <ModeTabs
          key={id}
          id={id}
          mode={mode}
          onMode={onMode}
          workspace={workspace}
        />
        <div className="keyboard-board" aria-label="AhaKey X1 配置示意图">
          {[5.5, 103.5].flatMap((x) =>
            [5.5, 48.5].map((y) => (
              <i
                className="board-screw"
                key={x + "-" + y}
                style={frame(x - 1.8, y - 1.8, 3.6, 3.6)}
              />
            )),
          )}
          <i className="board-cutout" style={frame(1.7, 22, 4.2, 12)} />
          <i className="board-key-bed" style={frame(10.3, 28, 67, 21)} />
          <button
            className="board-light"
            style={frame(13, 4.5, 53.5, 8.6)}
            aria-label="灯条与亮度"
            aria-pressed={part === "settings"}
            onClick={() => onSelect("settings")}
          >
            <span>灯条</span>
            <span className="light-track">
              {Array.from({ length: 9 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    opacity:
                      i >= 7 - mode && i <= 7
                        ? 1
                        : i === 8 || i === 6 - mode
                          ? 0.32
                          : 0.12,
                  }}
                />
              ))}
            </span>
          </button>
          <button
            className="board-display"
            style={frame(71.2, 7.7, 24.2, 13.4)}
            aria-label="LCD 屏幕"
            title={slot?.dirty ? "本地草稿" : "模式默认预览"}
            aria-pressed={part === "oled"}
            onClick={() => onSelect("oled")}
          >
            <span className="board-screen">
              {preview ? (
                <img
                  className={
                    !slot?.dirty && mode === 0 ? "claude-art" : undefined
                  }
                  src={preview}
                  alt=""
                />
              ) : (
                "等待自定义"
              )}
            </span>
          </button>
          {keyIcons.map((icon, i) => {
            const key = workspace.devices[id]?.keys[keyId(mode, i)];
            const caption = keyCaption(workspace, id, mode, i);
            return (
              <button
                key={i}
                className="board-key key-button"
                style={frame(10.2 + 17 * i, 29.2, 16.2, 16.8)}
                title={caption + " · " + actionLabel(key?.action ?? null)}
                aria-label={"Key " + (i + 1) + "，" + roleNames[i]}
                aria-pressed={part === "keymap" && selectedKey === i}
                onClick={() => onSelect("keymap", i)}
              >
                <span className="key-cap">
                  <StudioIcon name={icon} size={36} />
                </span>
                <span className="key-caption">{caption}</span>
                {key?.dirty && (
                  <i className="key-dirty" aria-label="未写入修改" />
                )}
              </button>
            );
          })}
          <button
            className="board-mode"
            style={frame(78.9, 40.9, 8, 10.2)}
            aria-label="模式与待机"
            aria-pressed={part === "mode"}
            onClick={() => onSelect("mode")}
          >
            <span>
              <StudioIcon name="power" size={16} />
            </span>
            <small>Mode</small>
          </button>
          <button
            className="board-lever"
            style={frame(87.8, 35.6, 6.8, 10.6)}
            aria-label="配置拨杆"
            aria-pressed={part === "lever"}
            onClick={() => onSelect("lever")}
          >
            <span
              className={
                "lever-track " +
                (position === 0 ? "up" : position === 1 ? "down" : "unknown")
              }
            >
              <i />
            </span>
            <small>{leverPositionLabel(position)}</small>
          </button>
        </div>
        <p className="canvas-caption">
          点按拨杆查看实体档位；其他部件可进入对应配置。
        </p>
      </div>
    </section>
  );
}
