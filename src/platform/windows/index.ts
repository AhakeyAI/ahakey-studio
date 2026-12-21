import { useUpdates } from "./Updates";

export const windows = {
  voice: true,
  inputMonitor: false,
  firmware: false,
  terminalFocus: false,
  nativeStatusHooks: false,
  aboutLabel: "Windows 预览版",
  useUpdates,
  bluetoothLabel: "打开 Windows 蓝牙设置",
  backgroundHelp:
    "关闭窗口后，Studio 仍在系统托盘中运行。退出应用前，请先等待键盘写入完成。",
  permissionsHelp: [
    "在“系统与权限”中打开 Windows 蓝牙设置并配对键盘，然后返回 Studio 重新扫描。",
    "在“语音输入”中准备本地模型，并在 Windows 麦克风设置中允许桌面应用访问。",
  ],
  systemNotice:
    "Windows 预览版支持本地语音转写。实体审批键和固件升级暂未开放。关闭窗口后 Studio 将保留在系统托盘中。",
  consumerHint: "键盘当前发送 Consumer Voice。请改用本地转写预设发送 F18。",
};
