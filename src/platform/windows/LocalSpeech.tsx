import type { VoiceView } from "../../runtime/types";

const status: Record<string, string> = {
  missing: "尚未下载",
  loading: "正在校验并加载模型…",
  downloading: "正在下载并校验模型…",
  granted: "已就绪",
  invalid: "模型校验失败，请重新下载",
  storageError: "无法读写模型，请检查磁盘空间和目录权限",
  downloadFailed: "下载失败，请检查网络后重试",
  loadFailed: "模型加载失败，请释放内存后刷新",
};

export function LocalSpeech({
  view,
  disabled,
  control,
  openMicrophone,
}: {
  view?: VoiceView | null;
  disabled: boolean;
  control: (action: string) => Promise<void>;
  openMicrophone: () => Promise<void>;
}) {
  const speech = view?.speech ?? "unknown";
  const busy = disabled || speech === "downloading" || speech === "loading";
  return (
    <div className="system-card">
      <h3>Windows 本地转写</h3>
      <dl className="permission-list" aria-live="polite">
        <div>
          <dt>默认麦克风</dt>
          <dd>
            {view?.microphone === "granted"
              ? "已检测到"
              : view?.microphone === "denied"
                ? "访问被拒绝"
                : "未检测到"}
          </dd>
        </div>
        <div>
          <dt>Whisper Base Q5</dt>
          <dd>{status[speech] ?? "未就绪"}</dd>
        </div>
      </dl>
      <p className="field-hint">
        {speech !== "granted" &&
          "首次使用需从 Hugging Face 下载约 60 MB 的多语言模型。"}
        录音只在本机处理，结束后显示文字。启用 AhaType
        整理时，只有文字会发送到云端。
      </p>
      <div className="voice-actions">
        {speech !== "granted" && (
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => control("permissions")}
          >
            下载并准备模型
          </button>
        )}
        <button disabled={busy} onClick={() => control("refresh")}>
          刷新状态
        </button>
        <button disabled={disabled} onClick={openMicrophone}>
          麦克风设置
        </button>
      </div>
      {view?.microphone !== "granted" && (
        <p className="field-hint">
          请连接麦克风，在 Windows 设置中允许桌面应用访问麦克风，然后刷新状态。
        </p>
      )}
    </div>
  );
}
