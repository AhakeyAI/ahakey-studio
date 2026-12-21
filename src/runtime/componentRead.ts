import { cancelConfigurationRead } from "./reads";
import { readConfiguration, startComponentRead } from "./client";
import type { ConfigurationDocument, ReadTarget } from "./types";

/** Await the exact accepted read, without reissuing any hardware request. */
export async function readComponentForEditing(
  generation: number,
  deviceId: string,
  target: ReadTarget,
  isCurrent: () => boolean,
): Promise<ConfigurationDocument> {
  let stopped = false;
  let requestId: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const current = () => {
    if (stopped || !isCurrent())
      throw new Error("连接或编辑目标已变化，请重新读取。");
  };
  const work = async () => {
    current();
    const accepted = await startComponentRead(generation, deviceId, target);
    requestId = accepted.requestId;
    if (stopped && requestId)
      await cancelConfigurationRead(generation, deviceId, requestId);
    current();
    if (!accepted.requestId)
      throw new Error("后台未返回读取凭据，请更新配套 Runtime。");
    while (true) {
      const document = await readConfiguration(generation, deviceId);
      current();
      if (
        document.deviceId !== deviceId ||
        document.read?.requestId !== accepted.requestId
      )
        throw new Error("本次读取已被新的设备操作替换，请重新读取。");
      if (document.read.status === "completed") return document;
      if (document.read.status === "cancelled") throw new Error("已取消读取。");
      if (document.read.status === "failed") {
        if (
          ["UNSUPPORTED_CONFIGURATION", "UNSUPPORTED_CAPABILITY"].includes(
            document.read.errorCode ?? "",
          )
        )
          return document;
        throw new Error(
          `设备读取失败（${document.read.errorCode ?? "未知原因"}）。`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      current();
    }
  };
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("组件读取超时，请重新读取。")),
          16_000,
        );
      }),
    ]);
  } finally {
    stopped = true;
    clearTimeout(timer);
    if (requestId)
      await cancelConfigurationRead(generation, deviceId, requestId);
  }
}
