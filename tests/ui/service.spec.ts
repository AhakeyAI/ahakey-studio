import { installSystem, serviceCalls } from "./support/system-fixture";
import { auditLayout } from "./support/visual-audit";
import { test, expect } from "@playwright/test";

test("closing the managed Runtime requires confirmation and does not automatically restart", async ({
  page,
}) => {
  await installSystem(page, "managed");
  await page.getByRole("button", { name: "设备信息", exact: true }).click();
  await page.getByRole("button", { name: "关闭 Runtime", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "关闭后台 Runtime？", exact: true }),
  ).toContainText("语音和审批联动停止");
  expect(await serviceCalls(page)).toEqual([]);
  await auditLayout(page, "confirm-service");
  await page
    .getByRole("dialog", { name: "关闭后台 Runtime？", exact: true })
    .getByRole("button", { name: "关闭 Runtime", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "启动 Runtime", exact: true }),
  ).toBeVisible();
  const reads = () => page.evaluate(() => (window as any).statusReads);
  const before = await reads();
  await page.clock.fastForward(2100);
  expect(await reads()).toBeGreaterThan(before);
  expect(await serviceCalls(page)).toEqual([
    { command: "runtime_service_stop" },
  ]);
  await page.getByRole("button", { name: "启动 Runtime", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "关闭 Runtime", exact: true }),
  ).toBeVisible();
  expect(await serviceCalls(page)).toEqual([
    { command: "runtime_service_stop" },
    { command: "runtime_service_start" },
  ]);
});
