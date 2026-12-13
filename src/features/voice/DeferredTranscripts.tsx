import { useEffect, useRef, useState } from "react";
import { describeError, transcriptRequest } from "../../runtime/client";
import type {
  ClientView,
  VoiceTranscript,
  VoiceTranscriptSummary,
} from "../../runtime/types";

const errors: Record<string, string> = {
  VOICE_COPY_FAILED: "复制失败，文稿已保留，请重试。",
  VOICE_COPY_UNCONFIRMED: "尚未确认复制成功，文稿已保留。",
  VOICE_TRANSCRIPT_CHANGED: "文稿已在其他窗口修改，请收起后重新核对。",
  VOICE_TRANSCRIPT_NOT_FOUND: "这份文稿已复制或不再可用。",
};
export function DeferredTranscripts({ runtime }: { runtime: ClientView }) {
  const entries = runtime.inspection?.snapshot.voice?.deferredTranscripts ?? [];
  if (
    !runtime.inspection?.methods.includes("voice.transcript") ||
    !entries.length
  )
    return null;
  return (
    <section className="deferred-transcripts" aria-label="保留的转写">
      <h3>
        保留的转写 <span className="badge">{entries.length}</span>
      </h3>
      <div className="transcript-list">
        {entries.map((entry) => (
          <TranscriptRow
            key={`${runtime.generation}:${entry.id}`}
            summary={entry}
            runtime={runtime}
          />
        ))}
      </div>
    </section>
  );
}
function TranscriptRow({
  summary,
  runtime,
}: {
  summary: VoiceTranscriptSummary;
  runtime: ClientView;
}) {
  const [expanded, setExpanded] = useState(false);
  const [entry, setEntry] = useState<VoiceTranscript | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const ready = runtime.status === "connected";
  function failure(cause: unknown) {
    if (alive.current)
      setError(
        errors[(cause as { code?: string }).code ?? ""] ?? describeError(cause),
      );
  }
  async function open() {
    setBusy(true);
    setError(null);
    try {
      const value = await transcriptRequest<VoiceTranscript>(
        runtime.generation,
        { action: "read", id: summary.id },
      );
      if (alive.current) {
        setEntry(value);
        setText(value.text);
        setExpanded(true);
      }
    } catch (cause) {
      failure(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function save(copy: boolean) {
    if (!entry) return;
    setBusy(true);
    setError(null);
    try {
      let current = entry;
      if (current.requiresReview && current.text !== text) {
        current = await transcriptRequest<VoiceTranscript>(runtime.generation, {
          action: "edit",
          id: current.id,
          revision: current.revision,
          text,
        });
        if (alive.current) setEntry(current);
      }
      if (copy) {
        await transcriptRequest(runtime.generation, {
          action: "copy",
          id: current.id,
          revision: current.revision,
          confirmedReview: current.requiresReview,
        });
      }
    } catch (cause) {
      failure(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <article
      className="transcript-item"
      data-retain-webview={busy || (!!entry && text !== entry.text)}
    >
      <div className="transcript-heading">
        <span>{summary.requiresReview ? "待核对的转写" : "待复制的转写"}</span>
        <button
          className="text-button"
          disabled={busy || !ready}
          onClick={() => (expanded ? setExpanded(false) : void open())}
        >
          {expanded ? "收起" : summary.requiresReview ? "核对" : "展开"}
        </button>
      </div>
      {!expanded ? (
        <p className="transcript-preview">{summary.preview}</p>
      ) : entry ? (
        <>
          {entry.requiresReview ? (
            <>
              {entry.previousText ? (
                <details open>
                  <summary>此前识别内容</summary>
                  <p className="transcript-full">{entry.previousText}</p>
                </details>
              ) : null}
              <label>
                核对后的文字
                <textarea
                  aria-label="核对后的文字"
                  value={text}
                  disabled={busy || !ready}
                  onChange={(event) => setText(event.target.value)}
                  rows={4}
                />
              </label>
            </>
          ) : (
            <p className="transcript-full">{entry.text}</p>
          )}
          <div className="voice-actions">
            {entry.requiresReview ? (
              <button
                disabled={busy || !ready || text === entry.text}
                onClick={() => void save(false)}
              >
                保存修改
              </button>
            ) : null}
            <button
              disabled={busy || !ready || !text.trim()}
              onClick={() => void save(true)}
            >
              {busy
                ? "处理中…"
                : entry.requiresReview
                  ? "复制核对后的文字"
                  : "复制文稿"}
            </button>
          </div>
        </>
      ) : null}
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
    </article>
  );
}
