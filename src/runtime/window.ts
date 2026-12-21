import { canCancelRead, cancelReads } from "./reads";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** Persisted drafts and Runtime tasks survive destruction; transient editors opt out. */
export function watchWindowClose(): () => void {
  if (!isTauri()) return () => {};
  const window = getCurrentWindow();
  let stopped = false;
  const attached = window.onCloseRequested(async (event) => {
    if (stopped) return;
    const retain = document.querySelector('[data-retain-webview="true"]');
    if (retain || canCancelRead()) {
      event.preventDefault();
      try {
        await cancelReads();
      } finally {
        if (retain) await window.hide();
        else await window.destroy();
      }
    }
    // onCloseRequested destroys the window when default is not prevented.
  });
  return () => {
    stopped = true;
    void attached.then((unlisten) => unlisten());
  };
}
