import { installSystem } from "./support/system-fixture";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";

test("permission changes come from Runtime, settings navigation never grants permission", async ({
  page,
}) => {
  await installSystem(page, "external");
  await page.getByRole("button", { name: "系统与权限", exact: true }).click();
  const panel = page.getByRole("region", { name: "输入监控状态" });
  await expect(panel).toContainText("权限未开启");
  await page
    .getByRole("button", { name: "打开输入监控权限", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "权限设置状态" }),
  ).toContainText("等待权限状态更新");
  await expect(panel).toContainText("未允许");
  await page.evaluate(() =>
    (window as any).updateInput({
      status: "listening",
      permission: "granted",
      devices: [{ inputDeviceId: "hid-a", name: "AhaKey X1" }],
    }),
  );
  await expect(panel).toContainText("已允许");
  await expect(panel).toContainText("已识别 1 个输入连接");
  await capture(page, "system-permissions", true);
  await page.evaluate(() =>
    (window as any).updateInput(
      { status: "listening", permission: "granted", devices: [] },
      "reconnecting",
    ),
  );
  await expect(panel).toContainText("状态未知");
  await expect(panel).not.toContainText("已允许");
  await page.evaluate(() => (window as any).updateInput(undefined));
  await expect(panel).toContainText("当前 Runtime 未提供输入状态");
  await page.evaluate(() => ((window as any).failSettings = true));
  await page.getByRole("button", { name: "打开蓝牙权限", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("无法打开系统设置");
  expect(await page.evaluate(() => (window as any).settingsCalls)).toEqual([
    "inputMonitoring",
    "bluetooth",
  ]);
});
