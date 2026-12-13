import type { AhaTypePlan } from "../../runtime/types";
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
export function openAhaType() {
  window.dispatchEvent(new Event("ahakey-open-ahatype"));
}
export const membershipLabel = {
  valid: "会员有效",
  expired: "服务已到期",
  unknown: "会员信息待刷新",
  unreadable: "会员有效期待核对",
};

export const plans: {
  id: AhaTypePlan;
  title: string;
  days: number;
  fallbackFen: number;
}[] = [
  { id: "monthly", title: "按月订阅", days: 30, fallbackFen: 100 },
  { id: "quarterly", title: "按季订阅", days: 90, fallbackFen: 270 },
  { id: "yearly", title: "按年订阅", days: 365, fallbackFen: 999 },
];
export function formatFen(value: number | null): string {
  return value === null ? "金额以支付页为准" : `¥${(value / 100).toFixed(2)}`;
}
export function quotaText(used: number, limit: number): string {
  return limit > 0
    ? `${used} / ${limit}`
    : used > 0
      ? `已用 ${used} · 无上限`
      : "暂无";
}
export const accountNotices: Record<string, string> = {
  switchAccount: "请输入要切换的账号。",
  couponRedeemed: "兑换成功，额度已更新。",
  orderCreated: "请使用微信扫码支付。",
  orderClosed: "已关闭订单显示。",
  paymentPaid: "支付成功，额度已更新。",
  paymentPaidRefreshNeeded: "支付成功，请刷新账户查看最新额度。",
  paymentPending: "暂未到账，请稍后刷新。",
  paymentFailed: "订单已关闭或支付失败，可重新创建订单。",
  paymentTimedOut: "自动查询已结束。已付款可点击“刷新到账”。",
};
