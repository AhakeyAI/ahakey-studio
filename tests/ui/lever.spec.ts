import { clearWorkspace } from "./support/workspace";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
import type { DeviceInformation } from "../../src/runtime/types";

const information: DeviceInformation = {
  connectionId: "lever-connection",
  firmware: {
    status: "reported",
    catalogKey: "x1-c582-hw2-p1-1.0.1-r001",
    version: "1.0.1-r001",
    hardwareRevision: "HW2",
    protocolProfile: "p1",
  },
  capabilities: {
    configurationReadback: "supported",
    k1Routes: "unknown",
    oledResources: "unknown",
    leverBindings: "supported",
  },
  signal: null,
  lever: {
    source: "readback",
    physicalPosition: 0,
    positions: [
      { bindType: 3, action: [0x73, 1, 4] },
      { bindType: 0, action: [] },
    ],
  },
};
test.beforeEach(async ({ page }) => {
  await installRuntime(page);
});
test("Physical lever positions survive rebinding and clear on disconnect", async ({
  page,
}) => {
  await test.step("physical upper position remains upper when its action is a shortcut", async () => {
    await page.goto("/");
    await page.evaluate(
      (info) =>
        (window as any as { studioTest: Harness }).studioTest.updateDevice({
          information: info,
          leverPosition: 0,
          lever: "shortcut",
        }),
      information,
    );
    await expect(page.locator(".lever-track")).toHaveClass(/\bup\b/);
    await expect(page.locator(".lever-metric strong")).toHaveText("上档");
    await page.getByRole("button", { name: "设备信息", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "设备信息", exact: true });
    await expect(dialog.locator("dl").first()).toContainText("当前绑定快捷键");
    await dialog.getByText("拨杆两档绑定", { exact: true }).click();
    await expect(
      dialog.locator('[aria-label="拨杆绑定"] > div').nth(0),
    ).toHaveText("上档快捷键");
    await expect(
      dialog.locator('[aria-label="拨杆绑定"] > div').nth(1),
    ).toHaveText("下档自动批准");
    await capture(page, "lever-bindings");
    await page.keyboard.press("Escape");
    await page.evaluate(() =>
      (window as any as { studioTest: Harness }).studioTest.updateDevice({
        leverPosition: 1,
        lever: "automatic",
      }),
    );
    await expect(page.locator(".lever-track")).not.toHaveClass(/\bup\b/);
    await expect(page.locator(".lever-metric strong")).toHaveText("下档");
  });

  await test.step("binding read is explicit and disconnect clears both positions and actions", async () => {
    await clearWorkspace(page);
    await page.goto("/");
    await page.getByRole("button", { name: "设备信息", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "设备信息", exact: true });
    await expect(dialog.getByText("未核对绑定", { exact: true })).toBeVisible();
    await dialog.getByText("拨杆两档绑定", { exact: true }).click();
    await page.evaluate((info) => {
      (window as any as { studioTest: Harness }).studioTest.leverReadback = {
        information: info,
        leverPosition: 0,
        lever: "shortcut",
      };
    }, information);
    await dialog
      .getByRole("button", { name: "读取拨杆绑定", exact: true })
      .click();
    // Connection identity replacement remounts the detail section to drop old async results.
    await dialog.getByText("拨杆两档绑定", { exact: true }).click();
    await expect(
      dialog.locator('[aria-label="拨杆绑定"] > div').first(),
    ).toHaveText("上档快捷键");
    expect(
      await page.evaluate(
        () =>
          (window as any as { studioTest: Harness }).studioTest.leverReadCount,
      ),
    ).toBe(1);
    expect(
      await page.evaluate(
        () => (window as any as { studioTest: Harness }).studioTest.requests,
      ),
    ).toEqual([]);
    await page.evaluate(() =>
      (window as any as { studioTest: Harness }).studioTest.updateDevice({
        connectionState: "disconnected",
      }),
    );
    await expect(dialog.locator('[aria-label="拨杆绑定"]')).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "读取拨杆绑定", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.locator(".lever-track")).toHaveClass(/unknown/);
    await page.evaluate(() =>
      (window as any as { studioTest: Harness }).studioTest.updateDevice({
        connectionState: "ready",
        leverPosition: null,
        information: null,
        lever: "automatic",
      }),
    );
    await expect(page.locator(".lever-metric strong")).toHaveText("档位未知");
    await expect(page.locator(".lever-metric strong")).toHaveAttribute(
      "title",
      "未核对绑定",
    );
  });
});
