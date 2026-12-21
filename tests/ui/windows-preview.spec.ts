import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { installRuntime } from "./support/runtime-fixture";

const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Win32" }),
  );
  await installRuntime(page, false, 0, false, true);
  await page.goto("/");
  await expect(
    page.getByText("已知 16 / 16 个键位", { exact: true }),
  ).toBeVisible();
});
test("Windows navigation and preview scope", async ({ page }) => {
  await page.getByLabel("更多菜单", { exact: true }).click();
  const menu = page.locator(".menu-popover");
  await expect(menu).toContainText("Windows 预览版");
  await expect(menu).not.toContainText("固件升级");
  await expect(menu).not.toContainText("语音输入");
  await menu
    .locator("button")
    .filter({ hasText: "关于 AhaKey Studio" })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Windows x64 预览版");
  await expect(page.getByRole("dialog")).toContainText(version);
});
test("Windows service and Bluetooth settings", async ({ page }) => {
  await page.getByRole("button", { name: "运行状态", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("打开 Windows 蓝牙设置");
  await expect(page.getByRole("dialog")).toContainText("后台 Runtime");
  await expect(page.getByRole("dialog")).not.toContainText("打开输入监控权限");
});
test("Windows editing and write request", async ({ page }) => {
  await page.getByRole("button", { name: "修改", exact: true }).click();
  await expect(page.getByRole("radiogroup", { name: "语音预设" })).toHaveCount(
    0,
  );
  await page.getByLabel("按键描述", { exact: true }).fill("Win64");
  await page.getByRole("button", { name: "写入键盘", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).studioTest.requests.length))
    .toBe(1);
});
