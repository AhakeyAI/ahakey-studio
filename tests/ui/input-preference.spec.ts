import { clearWorkspace } from "./support/workspace";
import { installSystem, serviceCalls } from "./support/system-fixture";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";

test(
  "Managed input preferences require consent and a verified replacement listener",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("saves the next-launch preference and applies it only after explicit stop and start", async () => {
      await installSystem(page, "managed");
      await page
        .getByRole("button", { name: "系统与权限", exact: true })
        .click();
      const toggle = page.getByRole("checkbox", {
        name: "后台输入观察",
        exact: true,
      });
      await expect(toggle).toBeEnabled();
      await page.evaluate(() =>
        (window as any).updateInput({
          status: "disabled",
          permission: "granted",
          devices: [],
        }),
      );
      const monitor = page.getByRole("region", { name: "输入监控状态" });
      await expect(monitor).toContainText("已允许");
      await expect(monitor).toContainText("未启用输入观察");
      await expect(toggle).not.toBeChecked();
      expect(await serviceCalls(page)).toEqual([]);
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
    });

    await test.step("first authorization waits for explicit opt-in, a replacement instance and a physical keyboard", async () => {
      await clearWorkspace(page);
      await page.goto("/");
      await page.getByRole("button", { name: "新手引导", exact: true }).click();
      await page.getByRole("button", { name: "语音与权限" }).click();
      const card = page.getByRole("region", { name: "输入监控状态" });
      await card.getByRole("button", { name: "拖拽授权输入监控" }).click();
      await page.evaluate(() => {
        const w = window as any;
        w.updateAccessibility(true);
        w.snapshot.voice.status = "recording";
        w.updateInput({
          status: "disabled",
          permission: "granted",
          devices: [],
        });
      });
      const action = card.getByRole("button", { name: "启用并重启后台" });
      await expect(action).toBeDisabled();
      await page.evaluate(() => {
        const w = window as any;
        w.updateAccessibility(true);
        w.failRestart = true;
      });
      expect(await serviceCalls(page)).toEqual([]);
      await action.click();
      await expect(card.getByRole("alert")).toContainText("后台未能启动");
      await page.evaluate(() => {
        (window as any).failRestart = false;
      });
      await action.click();
      await expect(card).toContainText("正在重启后台");
      await page.evaluate(() => (window as any).completeRestart());
      await expect(card).toContainText("正在检测实体键盘");
      await expect(card).not.toContainText("监听已就绪");
      await page.evaluate(() =>
        (window as any).updateInput({
          status: "listening",
          permission: "granted",
          devices: [{ inputDeviceId: "hid-123", name: "AhaKey X1" }],
        }),
      );
      await expect(card).toContainText("已检测到 AhaKey X1");
      const steps = page.getByRole("list", { name: "按键语音配置进度" });
      await expect(steps.getByLabel("已完成")).toHaveCount(3);
      await expect(steps.getByLabel("待完成")).toHaveCount(1);
      expect(await serviceCalls(page)).toEqual(
        Array(2).fill({ command: "runtime_activate_input", instanceId: "a" }),
      );
      await capture(page, "first-permission");
      await page.getByRole("button", { name: "关闭引导", exact: true }).click();
      await page
        .getByRole("button", { name: "系统与权限", exact: true })
        .click();
      await expect(
        page.getByRole("checkbox", { name: "后台输入观察" }),
      ).toBeChecked();
    });
  },
);
