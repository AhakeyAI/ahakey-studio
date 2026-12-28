import type { AhaTypePlan } from "../../runtime/types";
export { ahaTypeError } from "../../runtime/client";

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
