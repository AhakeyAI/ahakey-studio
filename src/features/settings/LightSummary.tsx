export const states = {
  sessionStart: "会话开始",
  userPromptSubmit: "提交提示",
  preToolUse: "工具调用前",
  permissionRequest: "等待批准",
  postToolUse: "工具调用后",
  notification: "通知",
  stop: "停止",
  taskCompleted: "任务完成",
  sessionEnd: "会话结束",
};
export const effects: Record<string, string> = {
  off: "关闭",
  singleMove: "单色移动",
  rainbowMove: "彩虹移动",
  rainbowWave: "彩虹波浪",
  rainbowWaveSlow: "慢速彩虹波浪",
  breathing: "呼吸",
  middleLight: "中间常亮",
  typingRipple: "按键波纹",
  comet: "彗星",
  scanBar: "扫描",
  pulseCenter: "中心脉冲",
  warningBlink: "警告闪烁",
  successSweep: "成功扫光",
  blueThinking: "蓝色思考",
  lowBattery: "低电量",
  chargingFlow: "充电流光",
  approvalWait: "等待审批",
};
export function LightSummary({
  lights,
}: {
  lights?: { state: string; effect: string }[];
}) {
  return (
    <dl className="light-summary">
      {Object.entries(states).map(([key, label]) => {
        const effect = lights?.find((item) => item.state === key)?.effect;
        return (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{effect ? (effects[effect] ?? effect) : "未读取"}</dd>
          </div>
        );
      })}
    </dl>
  );
}
