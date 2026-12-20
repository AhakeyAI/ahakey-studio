import { useEffect, useState, useRef } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { openSystemSettings } from "../../runtime/client";
import { version } from "../../../package.json";

const preference = "ahakey.studio.auto-update-check.v1",
  lastCheck = preference + ".last";
function setting(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function useUpdates() {
  const [automatic, setAuto] = useState(() => setting(preference) === "on");
  const [latest, setLatest] = useState<string | null>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const [progress, report] = useState<number | null>(null);
  const [saved, setSaved] = useState<{ version: string; name: string }>();
  const available = saved?.version === latest ? saved : undefined;
  async function download() {
    if (!latest || running.current) return;
    running.current = true;
    setError("");
    report(0);
    const updates = new Channel<number>();
    updates.onmessage = (value) => report(value);
    try {
      const name = await invoke<string>("download_release", {
        requested: latest,
        progress: updates,
      });
      setSaved({ version: latest, name });
    } catch {
      setError("下载或校验失败，请重新检查版本，或到发布页下载。");
    } finally {
      updates.onmessage = () => {};
      report(null);
      running.current = false;
    }
  }
  async function open(reveal: boolean) {
    if (!available || running.current) return;
    running.current = true;
    setError("");
    try {
      await invoke("open_release", { requested: available.version, reveal });
    } catch {
      setSaved(undefined);
      setError("无法校验或打开安装包，请重新下载。");
    } finally {
      running.current = false;
    }
  }
  async function check() {
    if (running.current) return;
    running.current = true;
    setChecking(true);
    setError("");
    try {
      const next = await invoke<string | null>("check_release");
      setLatest(next);
      try {
        localStorage.setItem(lastCheck, String(Date.now()));
        if (next) localStorage.setItem(preference + ".new", next);
        else localStorage.removeItem(preference + ".new");
      } catch {}
    } catch {
      setError("暂时无法获取适用于此 Mac 的正式版，请到发布页查看。");
    } finally {
      running.current = false;
      setChecking(false);
    }
  }
  useEffect(() => {
    if (!automatic) return;
    const cached = setting(preference + ".new");
    const age = Date.now() - Number(setting(lastCheck));
    if (age >= 0 && age < 86400000 && !cached) return;
    void check();
  }, [automatic]);
  function toggle(enabled: boolean) {
    try {
      localStorage.setItem(preference, enabled ? "on" : "off");
      setAuto(enabled);
    } catch {
      setError("无法保存更新偏好。");
    }
  }
  return {
    latest,
    panel: (
      <section className="control-stack">
        <h3>AhaKey Studio · {version}</h3>
        <label>
          <input
            type="checkbox"
            checked={automatic}
            onChange={(e) => toggle(e.target.checked)}
          />{" "}
          启动时自动检查 GitHub 正式版
        </label>
        <p role="status">
          {checking
            ? "正在检查更新…"
            : progress !== null
              ? "正在下载安装包 " + progress + "%"
              : error ||
                (available
                  ? "已验证并保存到下载文件夹。打开后将应用拖入“应用程序”。"
                  : "") ||
                (latest
                  ? "发现新版本 " + latest
                  : latest === null
                    ? "当前已是最新正式版"
                    : "仅检查版本，下载安装由你决定。")}
        </p>
        {progress !== null && (
          <progress aria-label="下载进度" max={100} value={progress} />
        )}
        {latest && !checking && progress === null && (
          <div className="voice-actions">
            {available ? (
              <>
                <button
                  className="primary-button"
                  onClick={() => void open(false)}
                >
                  打开安装包
                </button>
                <button
                  className="secondary-button"
                  title={available.name}
                  onClick={() => void open(true)}
                >
                  在访达中显示
                </button>
              </>
            ) : (
              <button
                className="primary-button"
                onClick={() => void download()}
              >
                下载并校验
              </button>
            )}
          </div>
        )}
        <div className="voice-actions">
          <button
            className="secondary-button"
            disabled={checking || progress !== null}
            onClick={check}
          >
            检查更新
          </button>
          <button
            className="secondary-button"
            onClick={() =>
              void openSystemSettings("releases").catch(() =>
                setError("无法打开发布页。"),
              )
            }
          >
            查看发布页
          </button>
        </div>
      </section>
    ),
  };
}
