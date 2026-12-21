import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
export function FirmwarePanel({
  version,
  hardware,
}: {
  version?: string | null;
  hardware?: string | null;
}) {
  const [error, fail] = useState(false);
  return (
    <section className="control-stack">
      <h3>USB 固件升级</h3>
      <dl className="key-value-summary">
        <dt>当前硬件</dt>
        <dd>{hardware ?? "未读取"}</dd>
        <dt>当前固件</dt>
        <dd>{version ?? "未读取"}</dd>
        <dt>内置固件</dt>
        <dd>X1 · 1.4.6</dd>
      </dl>
      <p>
        请先保存草稿并完成设备写入。升级工具可校验本地 HEX
        文件，默认保留键盘配置。升级后重新连接，在这里核对版本。
      </p>
      <button
        className="primary-button"
        onClick={() => {
          fail(false);
          void invoke("firmware_open").catch(() => fail(true));
        }}
      >
        打开升级工具
      </button>
      {error && <p role="alert">请从 macOS 版 AhaKey Studio 打开升级工具。</p>}
    </section>
  );
}
