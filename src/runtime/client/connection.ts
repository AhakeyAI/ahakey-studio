import type { ClientView, Inspection, RuntimeError } from "../types";
import { setReadSupport } from "../reads";
import { call, requireDesktop } from "./desktop";
import { Channel } from "@tauri-apps/api/core";
import { normalizeError } from "./errors";

export const initialView: ClientView = {
  status: "connecting",
  generation: 0,
  inspection: null,
  error: null,
  configurationEpochs: {},
};

export function watchRuntime(onUpdate: (view: ClientView) => void): () => void {
  try {
    requireDesktop();
  } catch (error) {
    onUpdate({
      ...initialView,
      status: "unavailable",
      error: error as RuntimeError,
    });
    return () => {};
  }
  const listenerId = crypto.randomUUID();
  const channel = new Channel<ClientView>();
  let stopped = false;
  channel.onmessage = (view) => {
    if (!stopped) {
      setReadSupport(
        view.generation,
        view.status === "connected" &&
          !!view.inspection?.methods.includes("configuration.cancelRead"),
        view.inspection?.snapshot.devices,
      );
      onUpdate(view);
    }
  };
  const attached = call("runtime_watch", { listenerId, channel }).catch(
    (error) => {
      if (!stopped)
        onUpdate({
          ...initialView,
          status: "unavailable",
          error: normalizeError(error),
        });
    },
  );
  return () => {
    stopped = true;
    // Cleanup waits for registration, so React StrictMode cannot leave an orphan observer.
    void attached
      .then(() => call("runtime_unwatch", { listenerId }))
      .catch(() => {});
  };
}

export function reconnectRuntime(): Promise<void> {
  return call("runtime_reconnect");
}

export function readRuntimeSnapshot(): Promise<Inspection> {
  return call("runtime_snapshot");
}
