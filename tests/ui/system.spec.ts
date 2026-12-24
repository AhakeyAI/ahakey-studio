import { clearWorkspace } from "./support/workspace";
import { installSystem } from "./support/system-fixture";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";

test("Managed permissions reflect fresh Runtime reports across navigation and service errors", async ({
  page,
}) => {
  await test.step("permission changes come from Runtime, settings navigation never grants permission", async () => {
    await installSystem(page, "managed");
    await page.evaluate(() =>
      (window as any).updateInput({
        status: "permissionDenied",
        permission: "denied",
        devices: [],
      }),
    );
    await page.getByRole("button", { name: "系统与权限", exact: true }).click();
    const panel = page.getByRole("region", { name: "输入监控状态" });
    await expect(panel).toContainText("权限未开启");
    await page
      .getByRole("button", { name: "拖拽授权输入监控", exact: true })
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
    await expect(page.getByRole("status", { name: "权限设置状态" })).toHaveText(
      "输入监控已授权。",
    );
    const access = page.getByRole("region", { name: "辅助功能状态" });
    await expect(access).toContainText("状态未知");
    await page.evaluate(() => (window as any).updateAccessibility(false));
    await access.getByRole("button", { name: "拖拽授权辅助功能" }).click();
    await expect(access).toContainText("未允许");
    await page.evaluate(() => (window as any).updateAccessibility(true));
    await expect(access).toContainText("已允许");
    await expect(page.getByRole("status", { name: "权限设置状态" })).toHaveText(
      "辅助功能已授权。",
    );
    await page.evaluate(() => (window as any).updateAccessibility(true, false));
    await expect(access).toContainText("状态未知");
    await capture(page, "system-permissions", true);
    await page.evaluate(() =>
      (window as any).updateInput(
        { status: "listening", permission: "granted", devices: [] },
        "reconnecting",
      ),
    );
    await expect(panel).toContainText("状态未知");
    await expect(
      page.getByRole("status", { name: "权限设置状态" }),
    ).toHaveCount(0);
    await expect(panel).not.toContainText("已允许");
    await page.evaluate(() => (window as any).updateInput(undefined));
    await expect(panel).toContainText("当前 Runtime 未提供输入状态");
    await page.evaluate(() => ((window as any).failSettings = true));
    await page
      .getByRole("button", { name: "打开蓝牙权限", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("无法打开系统设置");
    expect(await page.evaluate(() => (window as any).settingsCalls)).toEqual([
      "inputMonitoring",
      "accessibility",
      "bluetooth",
    ]);
  });

  await test.step("recover after a transient service error and wait for a fresh accessibility result", async () => {
    await clearWorkspace(page);
    await page.goto("/");
    await page.evaluate(() => {
      const w = window as any;
      w.failRead = true;
      w.updateAccessibility(true);
      w.snapshot.voice.permissionRevision = 7;
      w.updateInput(w.snapshot.input);
    });
    await page.getByRole("button", { name: "系统与权限", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("无法核对");
    await page.evaluate(() => {
      (window as any).failRead = false;
    });
    await page.clock.fastForward(2100);
    await expect(page.getByRole("alert")).toHaveCount(0);
    const card = page.getByRole("region", { name: "辅助功能状态" });
    await card.getByRole("button").click();
    await page.clock.fastForward(3500);
    await expect(card).not.toContainText("已允许");
    await page.evaluate(() => {
      const w = window as any;
      w.snapshot.voice.permissionRevision = 8;
      w.snapshot.voice.accessibility = false;
      w.updateInput(w.snapshot.input);
    });
    await expect(card).toContainText("未允许");
  });
});

test("external runtime never offers the Studio helper but terminal access is separate", async ({
  page,
}) => {
  await installSystem(page, "external");
  await page.getByRole("button", { name: "系统与权限", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "输入监控状态" }),
  ).toContainText("当前后台独立运行");
  await expect(
    page.getByRole("button", { name: "拖拽授权输入监控" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "拖拽授权辅助功能" }),
  ).toBeDisabled();
  const terminal = page.getByRole("region", { name: "终端高亮权限" });
  await terminal.getByRole("button").click();
  expect(await page.evaluate(() => (window as any).settingsCalls)).toEqual([
    "terminalAccessibility",
  ]);
  await page.evaluate(() => {
    (window as any).settings.terminalAccessibility = true;
  });
  await page.clock.fastForward(2100);
  await expect(terminal).toContainText("已允许");
  await expect(
    page.getByRole("region", { name: "辅助功能状态" }),
  ).toContainText("状态未知");
});
