import { useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { AhaTypeRequest, AhaTypeView } from "../../runtime/types";
import { formatFen, plans } from "./model";
export type AccountRequest = (request: AhaTypeRequest) => Promise<boolean>;
export function RechargePanel({
  view,
  disabled,
  canClose,
  request,
}: {
  view: AhaTypeView;
  disabled: boolean;
  canClose: boolean;
  request: AccountRequest;
}) {
  const order = view.order;
  const [copyStatus, setCopyStatus] = useState<{
    id: string;
    message: string;
  } | null>(null);
  async function copyLink() {
    if (!order) return;
    try {
      await writeText(order.paymentUrl);
      setCopyStatus({ id: order.outTradeNo, message: "支付链接已复制。" });
    } catch {
      setCopyStatus({
        id: order.outTradeNo,
        message: "复制失败，请重试或扫码支付。",
      });
    }
  }
  return (
    <section className="ahatype-recharge" aria-label="充值订阅">
      <h3>充值订阅</h3>
      <div className="ahatype-plans">
        {plans.map((plan) => (
          <button
            key={plan.id}
            disabled={disabled}
            onClick={() =>
              void request({ action: "createOrder", plan: plan.id })
            }
          >
            <strong>{plan.title}</strong>
            <span>
              {formatFen(
                view.profile?.rechargePricesFen?.[plan.id] ?? plan.fallbackFen,
              )}
            </span>
            <small>{plan.days} 天</small>
          </button>
        ))}
      </div>
      {order && (
        <section className="ahatype-order" aria-label="当前支付订单">
          <div className="ahatype-order-details">
            <img
              width="132"
              height="132"
              alt="微信支付二维码"
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(order.qrSvg)}`}
            />
            <div>
              <strong>
                {plans.find((p) => p.id === order.plan)?.title} ·{" "}
                {formatFen(order.amountFen)}
              </strong>
              <p>微信扫码完成支付，支付成功后会自动刷新额度。</p>
              <p className="ahatype-order-id">订单：{order.outTradeNo}</p>
              <p role="status">
                状态：
                {order.status === "failed"
                  ? "订单已关闭或支付失败"
                  : order.status === "paid"
                    ? "支付成功"
                    : "等待支付"}
              </p>
              {order.status === "pending" && (
                <small>
                  {order.polling
                    ? "正在自动查询到账状态"
                    : "自动查询已结束，可手动刷新到账"}
                </small>
              )}
            </div>
          </div>
          <div className="voice-actions">
            <button disabled={disabled} onClick={() => void copyLink()}>
              复制支付链接
            </button>
            <button
              disabled={disabled}
              onClick={() => void request({ action: "refreshOrder" })}
            >
              刷新到账
            </button>
            <button
              disabled={!canClose}
              onClick={() => void request({ action: "closeOrder" })}
            >
              关闭订单
            </button>
          </div>
          {copyStatus?.id === order.outTradeNo && (
            <p role="status">{copyStatus.message}</p>
          )}
        </section>
      )}
    </section>
  );
}
export function CouponForm({
  disabled,
  request,
}: {
  disabled: boolean;
  request: AccountRequest;
}) {
  const [code, setCode] = useState("");
  return (
    <form
      className="ahatype-coupon"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await request({ action: "redeemCoupon", code: code.trim() }))
          setCode("");
      }}
    >
      <label className="field-label">
        免费券兑换码
        <input
          value={code}
          maxLength={256}
          disabled={disabled}
          onChange={(e) => setCode(e.target.value)}
          required
        />
      </label>
      <button disabled={disabled || !code.trim()} type="submit">
        兑换
      </button>
    </form>
  );
}
