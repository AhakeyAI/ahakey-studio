import { platform } from "../../platform";
import type { VoiceView } from "../../runtime/types";
import { voiceActivity } from "../../runtime/voiceState";

const statuses: Record<string, string> = {
  unavailable: "语音组件未就绪",
  idle: "就绪",
  recording: "正在录音",
  finalizing: "正在完成转写",
  processing: "AhaType 整理中",
  inserting: "正在输出",
  completed: "转写完成",
  failed: "未完成",
};
export function voiceStatus(view?: VoiceView | null) {
  const { pending, starting } = voiceActivity(view);
  if (pending) return "语音键已按下";
  if (starting) return "正在启动麦克风";
  if (platform.localWhisper && view?.status === "idle") {
    if (view.speech === "loading" || view.speech === "downloading")
      return "正在准备模型";
    if (view.speech !== "granted") return "模型未就绪";
    if (view.microphone !== "granted") return "麦克风未就绪";
  }
  return statuses[view?.status ?? "unavailable"] ?? view?.status ?? "未就绪";
}
export const permissions: Record<string, string> = {
  unknown: "未知",
  notDetermined: "待授权",
  granted: "已授权",
  denied: "未授权",
};
export const errors: Record<string, string> = {
  VOICE_UNAVAILABLE: "语音组件未就绪，请更新并重启 Runtime。",
  VOICE_PERMISSION_REQUIRED: platform.localWhisper
    ? "请先准备本地模型并检查默认麦克风。"
    : "请先授予麦克风与语音识别权限。",
  VOICE_MICROPHONE_DENIED: "请在 Windows 设置中允许桌面应用访问麦克风。",
  VOICE_DEVICE_NOT_READY:
    "关联键盘尚未连接，或当前模式尚未读取。请连接后再保存。",
  VOICE_INPUT_REQUIRED: "请启用后台输入监听，并选择当前 AhaKey 输入设备。",
  VOICE_INPUT_NOT_READY: "请先松开键盘按键，确认输入监听正常后再启用。",
  VOICE_INPUT_LOST:
    "输入设备断开或监听停止，等待已绑定设备恢复；没有稳定身份时请重新选择。",
  VOICE_BUSY: "当前语音会话尚未结束。",
  VOICE_SESSION_CHANGED: "语音会话已变化，请查看当前状态。",
  VOICE_OFFLINE_UNAVAILABLE: "当前语言没有可用的本机识别能力。",
  VOICE_RECOGNIZER_UNAVAILABLE: "当前语言的语音识别暂不可用。",
  VOICE_MICROPHONE_UNAVAILABLE: "没有可用的麦克风输入。",
  VOICE_RECORDING_FAILED: "无法启动麦克风录音。",
  VOICE_RECOGNITION_FAILED: platform.localWhisper
    ? "本地转写失败，请重新试录。"
    : "语音识别失败，请检查权限与网络后重试。",
  VOICE_FINALIZATION_TIMEOUT: "等待最终转写超时，结果没有自动输出。",
  VOICE_NO_SPEECH: "没有识别到语音。",
};
export const outputs: Record<string, string> = {
  pasteSent: "已向原输入框发送粘贴",
  copied: "已复制",
  targetChanged: "输入位置已变化，请复制结果",
  permissionRequired: "自动输入需要辅助功能权限",
  secureField: "密码输入框不自动填入，请手动处理",
  copyFailed: "复制失败",
  insertFailed: platform.localWhisper
    ? "自动粘贴失败，请复制结果。"
    : "无法发送粘贴",
};
