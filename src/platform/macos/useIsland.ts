import { useEffect, useEffectEvent, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { describeError } from "../../runtime/client";

type IslandState = {
  enabled: boolean;
  route: "device" | "voice" | "lever" | "hooks" | "tasks" | "system" | null;
};

export function useIsland(
  mac: boolean,
  deviceId: string,
  open: (target: NonNullable<IslandState["route"]>) => void,
  onError: (message: string) => void,
) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const control = async (value?: boolean) => {
    try {
      const status = await invoke<IslandState>("island_control", {
        deviceId,
        enabled: value ?? null,
      });
      setEnabled(status.enabled);
      if (status.route) open(status.route);
    } catch (error) {
      onError(describeError(error));
    }
  };
  const refresh = useEffectEvent(() => void control());
  useEffect(() => {
    if (!mac) return;
    let live = true;
    const subscription = listen("studio-island-change", () => {
      if (live) refresh();
    });
    void subscription
      .then(() => {
        if (live) refresh();
      })
      .catch((error) => {
        if (live) onError(describeError(error));
      });
    return () => {
      live = false;
      void subscription.then((cancel) => cancel()).catch(() => {});
    };
  }, [mac, deviceId, onError]);
  return { enabled, toggle: () => control(!enabled) };
}
