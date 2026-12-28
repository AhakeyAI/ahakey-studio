import type { RuntimeError } from "../types";

const messages: Record<string, string> = {
  AHATYPE_LOGIN_REQUIRED: "请登录 AhaType 后再使用云端整理。",
  AHATYPE_DISABLED: "请开启 AhaType 云端整理。",
  AHATYPE_MEMBERSHIP_EXPIRED: "AhaType 服务已到期。",
  AHATYPE_MEMBERSHIP_UNKNOWN: "尚未确认会员有效期，请刷新账户。",
  AHATYPE_QUOTA_EXCEEDED: "AhaType 额度不足。",
  AHATYPE_TIMEOUT: "AhaType 整理超过 8 秒。",
  AHATYPE_NETWORK_ERROR: "暂时无法连接 AhaType。",
  AHATYPE_UNAVAILABLE: "AhaType 请求未完成，请稍后重试。",
  AHATYPE_INVALID_RESPONSE: "AhaType 未返回有效结果。",
  AHATYPE_ACCOUNT_CHANGED: "AhaType 账户已变化，请重新操作。",
  AHATYPE_ORDER_CHANGED: "订单已变化，请查看当前订单。",
  AHATYPE_ORDER_NOT_FOUND: "当前没有待查询的订单。",
  INVALID_PARAMS: "请检查输入内容后重试。",
  AHATYPE_BUSY: "AhaType 正在处理账户请求。",
  AHATYPE_HELPER_UPDATE_REQUIRED: "语音组件需要更新才能使用云端整理。",
  INVALID_AHATYPE_ACCOUNT: "账户数据无法读取，本地语音仍可使用。",
  STORAGE_ERROR: "账户状态未能保存，请检查后台存储状态。",
};
export function ahaTypeError(
  code: string,
  context: "voice" | "account" = "voice",
): string {
  if (context === "account" && code === "AHATYPE_TIMEOUT")
    return "AhaType 请求超时，请重试。";
  if (context === "account" && code === "AHATYPE_LOGIN_REQUIRED")
    return "请登录 AhaType 后再操作。";
  return messages[code] ?? "AhaType 操作未完成，请刷新账户后重试。";
}

export function normalizeError(error: unknown): RuntimeError {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return {
      code:
        "code" in error && typeof error.code === "string"
          ? error.code
          : "CLIENT_ERROR",
      message: error.message,
      outcomeUnknown:
        "outcomeUnknown" in error ? error.outcomeUnknown !== false : true,
    };
  }
  return {
    code: "CLIENT_ERROR",
    message: "操作未获得确认，请查询原任务结果。",
    outcomeUnknown: true,
  };
}

export function describeError(error: unknown): string {
  const problem = normalizeError(error);
  if (
    problem.code.startsWith("AHATYPE_") ||
    problem.code === "INVALID_AHATYPE_ACCOUNT"
  )
    return ahaTypeError(problem.code);
  return (
    (
      {
        READ_CANCELLED: "已取消读取。",
        VOICE_DEVICE_REQUIRED:
          "请在语音设置中关联当前蓝牙键盘，再启用已保存的语音预设。",
        VOICE_FN_UNAVAILABLE:
          "Fn/Globe 输入组件尚未就绪，请更新并重启匹配的后台组件。",
        VOICE_ROUTE_CONFLICT: "此模式的语音预设已变化，请核对当前配置。",
        VOICE_PROCESSING_UNAVAILABLE:
          "当前 Runtime 或语音组件不支持云端整理，请使用本地转写。",
      } as Record<string, string>
    )[problem.code] ?? problem.message
  );
}
