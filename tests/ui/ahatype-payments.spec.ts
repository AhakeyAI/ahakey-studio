import { clearWorkspace } from "./support/workspace";
import { test, expect } from "@playwright/test";
import { installAccount, setup, login } from "./support/ahatype-fixture";
import type { Harness } from "./support/runtime-fixture";
import { auditLayout } from "./support/visual-audit";
async function account(page: import("@playwright/test").Page) {
  await setup(page);
  await page.evaluate(() =>
    (window as unknown as { studioTest: Harness }).studioTest.updateAhaType({
      features: ["payments", "coupons", "switchAccount"],
    }),
  );
  await page.getByRole("button", { name: /^AhaType/ }).click();
  await expect(page.getByLabel("手机号", { exact: true })).toBeFocused();
  await login(page);
}
test("AhaType checkout, recovery and coupon access follow the account and Runtime capabilities", async ({
  page,
}) => {
  await installAccount(page);

  await test.step("native plans, QR and clipboard remain connected to background account updates", async () => {
    await account(page);
    await page.evaluate(() => {
      const h = (window as unknown as { studioTest: Harness }).studioTest;
      // Profile updates use the same snapshot surface as live Runtime events.
      h.updateAhaType({
        profile: {
          phone: "test-phone",
          validUntil: "2099-01-01",
          usedDaily: 4,
          limitDaily: 0,
          usedWeekly: 0,
          limitWeekly: 0,
          usedMonthly: 10,
          limitMonthly: 10000,
          rechargePricesFen: { monthly: 123, quarterly: 345, yearly: 999 },
        },
      });
    });
    await expect(
      page.getByText("已用 4 · 无上限", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("暂无", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /按月订阅/ })).toContainText(
      "¥1.23",
    );
    await expect(page.getByRole("button", { name: /按年订阅/ })).toContainText(
      "365 天",
    );
    await page.getByRole("button", { name: /按季订阅/ }).click();
    const order = page.getByRole("region", { name: "当前支付订单" });
    await expect(order).toContainText("¥3.45");
    await expect(page.getByAltText("微信支付二维码")).toBeVisible();
    await page
      .getByRole("button", { name: "复制支付链接", exact: true })
      .click();
    await expect(
      page.getByText("支付链接已复制。", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest
            .copiedPaymentLinks,
      ),
    ).toEqual(["weixin://wxpay/bizpayurl?pr=test-only"]);
    await auditLayout(page, "ahatype-payment");
    await page.getByRole("button", { name: "完成", exact: true }).click();
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.completePayment(),
    );
    await page.getByRole("button", { name: /^AhaType/ }).click();
    await expect(order).toHaveCount(0);
    await expect(page.getByText("10 / 50000", { exact: true })).toBeVisible();
    const calls = await page.evaluate(
      () =>
        (window as unknown as { studioTest: Harness }).studioTest
          .accountRequests,
    );
    expect(calls.filter((c) => c.action === "createOrder")).toEqual([
      { action: "createOrder", plan: "quarterly" },
    ]);
    expect(calls.filter((c) => c.action === "refresh")).toHaveLength(1);
  });

  await test.step("coupon errors retain input, success refreshes quota and switch account clears order", async () => {
    await clearWorkspace(page);
    await account(page);
    await page
      .getByLabel("免费券兑换码", { exact: true })
      .fill(" coupon-test ");
    await page.evaluate(() =>
      (window as unknown as { studioTest: Harness }).studioTest.failAccount(
        "AHATYPE_UNAVAILABLE",
      ),
    );
    await page.getByRole("button", { name: "兑换", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("请求未完成");
    await expect(page.getByLabel("免费券兑换码", { exact: true })).toHaveValue(
      " coupon-test ",
    );
    await page.getByRole("button", { name: "兑换", exact: true }).click();
    await expect(page.getByLabel("免费券兑换码", { exact: true })).toHaveValue(
      "",
    );
    await expect(page.getByText("3 / 500", { exact: true })).toBeVisible();
    await page.getByLabel("启用 AhaType 云端整理").check();
    await page.getByRole("button", { name: /按月订阅/ }).click();
    await page.getByRole("button", { name: "切换账号", exact: true }).click();
    await expect(page.getByLabel("手机号", { exact: true })).toBeFocused();
    await expect(page.getByLabel("手机号", { exact: true })).toHaveValue(
      "test-phone",
    );
    await expect(page.getByLabel("密码", { exact: true })).toHaveValue("");
    await expect(page.getByAltText("微信支付二维码")).toHaveCount(0);
    await expect(page.getByLabel("启用 AhaType 云端整理")).toBeChecked();
    const calls = await page.evaluate(
      () =>
        (window as unknown as { studioTest: Harness }).studioTest
          .accountRequests,
    );
    expect(calls.filter((c) => c.action === "redeemCoupon")).toEqual([
      { action: "redeemCoupon", code: "coupon-test" },
      { action: "redeemCoupon", code: "coupon-test" },
    ]);
  });

  await test.step("timed-out and failed orders retain manual refresh and close controls", async () => {
    await clearWorkspace(page);
    await account(page);
    await page.getByRole("button", { name: /按年订阅/ }).click();
    await page.evaluate(() => {
      const h = (window as unknown as { studioTest: Harness }).studioTest;
      h.updateAhaType({
        notice: "paymentTimedOut",
        order: {
          plan: "yearly",
          amountFen: null,
          outTradeNo: "timeout-order",
          paymentUrl: "https://example.com/test",
          qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
          status: "pending",
          polling: false,
        },
      });
    });
    await expect(page.getByText(/金额以支付页为准/)).toBeVisible();
    await expect(
      page.getByText("自动查询已结束，可手动刷新到账", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "刷新到账", exact: true }).click();
    await expect(
      page.getByText("暂未到账，请稍后刷新。", { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      const h = (window as unknown as { studioTest: Harness }).studioTest;
      h.updateAhaType({
        notice: "paymentFailed",
        order: {
          plan: "yearly",
          amountFen: 999,
          outTradeNo: "failed-order",
          paymentUrl: "https://example.com/test",
          qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
          status: "failed",
          polling: false,
        },
      });
    });
    await expect(
      page.getByRole("region", { name: "当前支付订单" }),
    ).toContainText("订单已关闭或支付失败");
    await expect(
      page.getByRole("button", { name: "刷新到账", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "关闭订单", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "当前支付订单" }),
    ).toHaveCount(0);
  });

  await test.step("basic Runtime keeps account usable without exposing unsupported payments", async () => {
    await clearWorkspace(page);
    await setup(page);
    await page.getByRole("button", { name: /^AhaType/ }).click();
    await login(page);
    await expect(
      page.getByRole("button", { name: "切换账号", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("region", { name: "充值订阅" })).toHaveCount(0);
    await expect(page.getByLabel("免费券兑换码", { exact: true })).toHaveCount(
      0,
    );
  });
});
