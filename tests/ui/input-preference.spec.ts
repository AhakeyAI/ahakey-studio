import { installSystem, serviceCalls } from "./support/system-fixture";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";

test(
  "saves the next-launch preference and applies it only after explicit stop and start",
  { tag: "@smoke" },
  async ({ page }) => {
    await installSystem(page, "managed");
    await page.getByRole("button", { name: "系统与权限", exact: true }).click();
    const toggle = page.getByRole("checkbox", {
      name: "后台输入观察",
      exact: true,
    });
    await expect(toggle).toBeEnabled();
    await toggle.check();
    await expect(toggle).toBeChecked();
    await expect(
      page.getByRole("region", { name: "后台输入观察设置" }),
    ).toContainText("已保存，等待下次后台启动");
    expect(await serviceCalls(page)).toEqual([
      { command: "runtime_set_input_monitor", enabled: true },
    ]);
    await expect(
      page.getByRole("region", { name: "输入监控状态" }),
    ).toContainText("未启用输入观察");
    await page
      .getByRole("button", { name: "关闭 Runtime", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "关闭后台 Runtime？", exact: true })
      .getByRole("button", { name: "关闭 Runtime", exact: true })
      .click();
    await page
      .getByRole("button", { name: "启动 Runtime", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "输入监控状态" }),
    ).toContainText("等待授权");
    await page.clock.fastForward(2100);
    await expect(
      page.getByRole("region", { name: "后台输入观察设置" }),
    ).not.toContainText("已保存，等待下次后台启动");
    await expect(toggle).toBeChecked();
    expect(await serviceCalls(page)).toEqual([
      { command: "runtime_set_input_monitor", enabled: true },
      { command: "runtime_service_stop" },
      { command: "runtime_service_start" },
    ]);
    await capture(page, "input-settings", true);
  },
);
