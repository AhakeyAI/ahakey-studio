import { platform } from "../../platform";
import { useState } from "react";
import { StudioIcon, type IconName } from "../../components/StudioIcon";
type Topic = {
  title: string;
  icon: IconName;
  paragraphs: string[];
  available?: boolean;
};
const topics = (
  [
    {
      title: "总览",
      icon: "info",
      paragraphs: [
        "连接键盘后读取配置。修改保存在本机，确认写入后才会更新键盘。",
        platform.backgroundHelp,
      ],
    },
    {
      title: "键盘模式",
      icon: "keyboard",
      paragraphs: [
        "Claude、GrokBuild、Codex 和 custom 各有一组配置。双击或按 F2 可修改本机显示名称。硬件切换模式时，编辑区自动跟随。",
        "点击模式标签可查看其他配置，不会切换硬件模式。各模式的草稿独立保存。",
      ],
    },
    {
      title: "画布与按键",
      icon: "check",
      paragraphs: [
        "点击按键先查看当前设置，再点“修改”编辑动作和描述。点击灯条调整亮度。",
        "“从设备完整读取”查询键盘，读回后显示键位并保留未写入的修改。“刷新已知键位”读取后台缓存。",
        "每次只写入当前按键的动作和描述。设备值变化时，可采用读回值或确认修改；写入后区分已确认与读回成功。",
      ],
    },
    {
      title: "LCD 屏幕",
      icon: "screen",
      paragraphs: [
        "支持 PNG、JPEG 和 GIF，文件最大 2 MiB。图片可裁剪到 160 × 80。",
        "GIF 需为 160 × 80、100 毫秒帧间隔、无限循环。各位置的帧数上限见编辑区。",
        "上传覆盖所选位置，可在任务记录中暂停或继续。",
        "预览来自本地文件，设备暂不支持导出原图。透明区域显示为黑色。",
      ],
    },
    {
      title: "任务与恢复",
      icon: "tasks",
      paragraphs: [
        "断线或重开应用后会查询原任务，不会重复提交。",
        "继续暂停任务时会核对设备，跳过已完成的部分；发现冲突时暂停。",
      ],
    },
    {
      title: "权限诊断",
      icon: "settings",
      paragraphs: platform.permissionsHelp,
    },
    {
      title: "语音输入",
      available: platform.voice,
      icon: "microphone",
      paragraphs: [
        platform.localWhisper
          ? "在“语音输入”中下载模型并试录。给当前模式的 Voice 键写入本地转写预设，选择输入设备及关联键盘，启用按键录音并保存。"
          : "在“语音输入”中授权并选择输入设备。Voice 键需发送 F18，支持按住或点击录音。",
      ],
    },
  ] as Topic[]
).filter((item) => item.available !== false);
export function HelpPanel() {
  const [selected, setSelected] = useState(0);
  const topic = topics[selected];
  return (
    <div className="help-layout">
      <div className="help-topics" aria-label="帮助主题">
        {topics.map((item, index) => (
          <button
            key={item.title}
            aria-pressed={index === selected}
            onClick={() => setSelected(index)}
          >
            <StudioIcon name={item.icon} />
            {item.title}
          </button>
        ))}
      </div>
      <article className="help-article">
        <h3>{topic.title}</h3>
        {topic.paragraphs.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </article>
    </div>
  );
}
