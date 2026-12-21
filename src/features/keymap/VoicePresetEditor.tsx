import { platform } from "../../platform";
import { openAhaType } from "../ahatype/model";
import type {
  Action,
  VoiceRouteSettings,
  VoiceView,
} from "../../runtime/types";
import { ActionEditor } from "./ActionEditor";

export const voicePresetName = (preset: VoiceRouteSettings["preset"]) =>
  ({
    systemDictation: platform.localWhisper
      ? "Consumer Voice"
      : "macOS 原生转写",
    appTranscription: platform.localWhisper ? "本地转写 · F18" : "AhaType 转写",
    fnGlobe: "Fn/Globe",
    custom: "自定义快捷键",
  })[preset];

export function VoicePresetEditor({
  settings,
  action,
  consumerSupported,
  voice,
  supportsAhaType,
  onChange,
}: {
  settings: VoiceRouteSettings;
  action: Action;
  consumerSupported: boolean;
  supportsAhaType?: boolean;
  voice?: VoiceView | null;
  onChange: (settings: VoiceRouteSettings, action: Action) => void;
}) {
  const custom = settings.preset === "custom" || settings.preset === "fnGlobe";
  function select(preset: VoiceRouteSettings["preset"]) {
    onChange(
      { ...settings, preset },
      preset === "systemDictation"
        ? { type: "consumer", usage: 207 }
        : preset === "appTranscription" || preset === "fnGlobe"
          ? {
              type: "shortcut",
              modifiers: [],
              keyCode: preset === "fnGlobe" ? 110 : 109,
            }
          : { type: "disabled" },
    );
  }
  return (
    <>
      <div className="voice-options" role="radiogroup" aria-label="语音预设">
        {(["systemDictation", "appTranscription", "custom"] as const)
          .filter(
            (preset) => !platform.localWhisper || preset !== "systemDictation",
          )
          .map((preset) => (
            <label key={preset}>
              <input
                type="radio"
                name="voice-preset"
                value={preset}
                checked={(custom ? "custom" : settings.preset) === preset}
                disabled={preset === "systemDictation" && !consumerSupported}
                onChange={() => select(preset)}
              />
              {voicePresetName(preset)}
            </label>
          ))}
      </div>
      {settings.preset === "systemDictation" && (
        <p className="field-hint">
          {platform.localWhisper
            ? platform.consumerHint
            : "键盘发送 Consumer Voice，由 macOS 系统听写处理。请先在系统设置中开启听写。"}
        </p>
      )}
      {settings.preset === "appTranscription" && (
        <>
          <p className="field-hint">
            {platform.localWhisper
              ? "写入后，在语音输入中选择这台键盘和录音方式。此处阈值仅用于短按与长按组合模式。"
              : "F18 触发 Studio 本地转写，短按开始或结束，长按说话、松开结束。"}
          </p>
          <label className="field-label">
            长按阈值（毫秒）
            <input
              aria-label="当前模式长按阈值"
              type="number"
              min={200}
              max={2000}
              step={50}
              value={
                Number.isFinite(settings.policy.longPressThresholdMs)
                  ? settings.policy.longPressThresholdMs
                  : ""
              }
              onChange={(e) =>
                onChange(
                  {
                    ...settings,
                    policy: {
                      ...settings.policy,
                      longPressThresholdMs:
                        e.target.value === "" ? NaN : Number(e.target.value),
                    },
                  },
                  action,
                )
              }
            />
          </label>
          {supportsAhaType ? (
            <>
              <label className="ahatype-toggle">
                <input
                  type="checkbox"
                  checked={settings.policy.shortPressAhaType}
                  onChange={(e) =>
                    onChange(
                      {
                        ...settings,
                        policy: {
                          ...settings.policy,
                          shortPressAhaType: e.target.checked,
                        },
                      },
                      action,
                    )
                  }
                />
                短按使用 AhaType 整理
              </label>
              <label className="ahatype-toggle">
                <input
                  type="checkbox"
                  checked={settings.policy.longPressAhaType}
                  onChange={(e) =>
                    onChange(
                      {
                        ...settings,
                        policy: {
                          ...settings.policy,
                          longPressAhaType: e.target.checked,
                        },
                      },
                      action,
                    )
                  }
                />
                长按使用 AhaType 整理
              </label>
              <button
                type="button"
                className="secondary-button"
                onClick={openAhaType}
              >
                管理 AhaType 账户
              </button>
            </>
          ) : (
            <p className="field-hint">
              当前 Runtime 未提供 AhaType，已回退到本地语音识别。
            </p>
          )}
        </>
      )}
      {custom && (
        <>
          {!platform.localWhisper && (
            <label className="field-label">
              快捷键方式
              <select
                aria-label="快捷键方式"
                value={settings.preset === "fnGlobe" ? "fnGlobe" : "custom"}
                onChange={(e) =>
                  select(e.target.value as VoiceRouteSettings["preset"])
                }
              >
                <option value="custom">普通快捷键或宏</option>
                <option value="fnGlobe">Fn/Globe</option>
              </select>
            </label>
          )}
          {!platform.localWhisper && settings.preset === "fnGlobe" ? (
            <>
              <p className="field-hint">
                键盘发送 F19，后台仅将关联键盘转换为
                Fn/Globe。请在目标输入法中选择
                Fn/Globe，并在语音设置中关联这台键盘。
              </p>
              <p className="field-hint">
                {voice?.fnMapping?.status === "active"
                  ? "关联键盘的 Fn/Globe 映射已启用。"
                  : voice?.fnMapping?.status === "conflict"
                    ? "该键盘已有用户设置的 F19 映射，请先处理映射冲突。"
                    : [
                          "timeout",
                          "unavailable",
                          "storageError",
                          "readError",
                          "writeError",
                          "restoreError",
                        ].includes(voice?.fnMapping?.status ?? "unavailable")
                      ? "Fn/Globe 映射尚未就绪，请检查后台输入组件与系统权限。"
                      : "映射会按键盘的实际模式启用；切换到其他预设时恢复原映射。"}
              </p>
            </>
          ) : (
            <>
              <ActionEditor
                action={action}
                onChange={(next) => onChange(settings, next)}
              />
              <p className="field-hint">
                {platform.localWhisper
                  ? "要使用按键录音，请选择本地转写预设。"
                  : "自定义 F18/F19 原样发送，不启动 Studio 转写或 Fn/Globe 转换。"}
              </p>
            </>
          )}
        </>
      )}
    </>
  );
}
