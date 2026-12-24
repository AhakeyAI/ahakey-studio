import { useUpdates } from "./Updates";
export const macos = {
  voice: true,
  inputMonitor: true,
  firmware: true,
  terminalFocus: true,
  nativeStatusHooks: true,
  aboutLabel: null,
  useUpdates,
  bluetoothLabel: "打开蓝牙权限",
  backgroundHelp:
    "关闭 Studio 后，后台继续处理已开始的任务。macOS 的灵动岛显示语音与工具状态，可在右上角更多菜单中开关。",
  permissionsHelp: [
    "在“系统与权限”选择输入监控或辅助功能，将浮窗图标拖入系统列表并开启，Studio 会自动检测。",
    "Voice 和审批按键需要后台输入监听，编辑键位和上传画面无需开启。授权后点「启用并重启后台」，检测到键盘后核对四个模式即可启用语音键。",
  ],
  systemNotice: null,
  consumerHint:
    "交给 macOS 系统听写，Studio 不启动录音。仅更改当前模式的 Voice 键。",
};
