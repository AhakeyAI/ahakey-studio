import { invoke, isTauri, type InvokeArgs } from "@tauri-apps/api/core";
import type { RuntimeError } from "../types";

export function requireDesktop() {
  if (!isTauri())
    throw {
      code: "DESKTOP_REQUIRED",
      message: "请在 AhaKey Studio 桌面应用中连接 Runtime。",
      outcomeUnknown: false,
    } satisfies RuntimeError;
}

export async function call<T>(command: string, args?: InvokeArgs): Promise<T> {
  requireDesktop();
  return invoke<T>(command, args);
}
