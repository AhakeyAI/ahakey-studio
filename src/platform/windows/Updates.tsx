import { version } from "../../../package.json";

export function useUpdates() {
  return {
    latest: null,
    panel: (
      <section className="control-stack">
        <h3>AhaKey Studio · {version}</h3>
        <p>Windows x64 预览版</p>
        <p>
          已包含 AhaKey Runtime。关闭窗口后，可从系统托盘重新打开
          Studio。选择「退出 AhaKey Studio」会同时关闭由本应用启动的 Runtime。
        </p>
        <p>此本地版本未启用自动更新。</p>
      </section>
    ),
  };
}
