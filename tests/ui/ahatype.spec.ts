import { clearWorkspace } from "./support/workspace";
import { test, expect } from "@playwright/test";
import { type Harness } from "./support/runtime-fixture";
import { auditLayout } from "./support/visual-audit";
import { installAccount, setup, login } from "./support/ahatype-fixture";
test(
  "AhaType login, quota, logout and timeout preserve the requested voice policy",
  { tag: "@smoke" },
  async ({ page }) => {
    await installAccount(page);

    await test.step("cloud save opens account and keeps the scoped Voice draft through login", async () => {
      await setup(page);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await page.getByRole("radio", { name: "AhaType 转写" }).check();
      await page.getByLabel("当前模式长按阈值").fill("800");
      await page.getByLabel("短按使用 AhaType 整理").check();
      await page.getByRole("button", { name: "写入键盘", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "AhaType", exact: true });
      await expect(dialog).toBeVisible();
      await login(page);
      await page.getByLabel("启用 AhaType 云端整理").check();
      await auditLayout(page, "ahatype-account");
      await dialog.getByRole("button", { name: "完成", exact: true }).click();
      await expect(page.getByLabel("当前模式长按阈值")).toHaveValue("800");
      await expect(page.getByLabel("短按使用 AhaType 整理")).toBeChecked();
      await page.getByRole("button", { name: "写入键盘", exact: true }).click();
      const requests = await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest.requests,
      );
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        mode: 2,
        voice: {
          settings: {
            policy: {
              shortPressAhaType: true,
              longPressAhaType: false,
              longPressThresholdMs: 800,
            },
          },
        },
      });
      const stored = await page.evaluate(() => JSON.stringify(localStorage));
      expect(stored).not.toContain("synthetic-password");
      expect(stored).not.toContain("test-phone");
    });

    await test.step("quota failure keeps account while authentication expiry returns to login", async () => {
      await clearWorkspace(page);
      await setup(page);
      await page.getByRole("button", { name: /^AhaType/ }).click();
      await login(page);
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.failAccount(
          "AHATYPE_QUOTA_EXCEEDED",
        ),
      );
      await page.getByRole("button", { name: "刷新账户", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText("额度不足");
      await expect(
        page.getByRole("button", { name: "退出登录", exact: true }),
      ).toBeVisible();
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.failAccount(
          "AHATYPE_LOGIN_REQUIRED",
        ),
      );
      await page.getByRole("button", { name: "刷新账户", exact: true }).click();
      await expect(page.getByLabel("密码", { exact: true })).toHaveValue("");
      await expect(page.getByRole("alert")).toContainText("请登录");
    });

    await test.step("registration and logout preserve the explicit cloud master switch", async () => {
      await clearWorkspace(page);
      await setup(page);
      await page.getByRole("button", { name: /^AhaType/ }).click();
      await page.getByLabel("启用 AhaType 云端整理").check();
      await page.getByRole("button", { name: "注册账户", exact: true }).click();
      await page.getByLabel("手机号", { exact: true }).fill("test-phone");
      await page.getByLabel("密码", { exact: true }).fill("synthetic-password");
      await page
        .getByRole("button", { name: "注册并登录", exact: true })
        .click();
      await page.getByRole("button", { name: "退出登录", exact: true }).click();
      await expect(page.getByLabel("启用 AhaType 云端整理")).toBeChecked();
      const requests = await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest
            .accountRequests,
      );
      expect(requests.map((r) => r.action)).toEqual([
        "setEnabled",
        "register",
        "logout",
      ]);
    });

    await test.step("processing is visible and timeout explains preserved original", async () => {
      await clearWorkspace(page);
      await setup(page);
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.updateVoice({
          status: "processing",
          sessionId: "voice-1",
          text: "本地原文",
        }),
      );
      await page.getByRole("button", { name: /^语音输入/ }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "AhaType 整理中" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "开始试录", exact: true }),
      ).toBeEnabled();
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.updateVoice({
          status: "completed",
          processingError: "AHATYPE_TIMEOUT",
        }),
      );
      await expect(
        page.getByText("AhaType 整理超过 8 秒。已保留本地原文。", {
          exact: true,
        }),
      ).toBeVisible();
    });
  },
);
