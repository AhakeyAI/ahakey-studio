import { clearWorkspace } from "./support/workspace";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
import type { DeviceInformation } from "../../src/runtime/types";

test.beforeEach(async ({ page }) => {
  await installRuntime(page);
});
const information = (
  hardware: "HW1" | "HW2",
  connectionId: string,
): DeviceInformation => ({
  connectionId,
  firmware: {
    status: "reported",
    catalogKey: `x1-c582-${hardware.toLowerCase()}-p1-1.0.1-r001`,
    version: "1.0.1-r001",
    hardwareRevision: hardware,
    protocolProfile: "p1",
  },
  capabilities: {
    configurationReadback: "supported",
    k1Routes: "unknown",
    oledResources: "unsupported",
  },
  signal: { dbm: -48, observedAtMs: Date.now() },
});

test("Device identity and signal expire with the connection and age", async ({
  page,
}) => {
  await test.step("device facts follow connection evidence and never retain a disconnected keyboard identity", async () => {
    await page.goto("/");
    await page.evaluate(
      (info) =>
        (window as any as { studioTest: Harness }).studioTest.updateDevice({
          information: info,
        }),
      information("HW1", "first"),
    );
    await page
      .getByRole("button", { name: "设备信息", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "设备信息", exact: true });
    await expect(dialog.getByText("HW1", { exact: true })).toBeVisible();
    await expect(dialog.getByText("-48 dBm", { exact: true })).toBeVisible();
    await dialog.getByText("功能支持情况", { exact: true }).click();
    await expect(
      dialog.getByText("本次查询已确认", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText("未核对", { exact: true })).toBeVisible();
    await expect(dialog.getByText("未提供支持", { exact: true })).toBeVisible();
    await capture(page, "device-information");
    // Even a legacy peer that leaves stale values in a disconnected event must
    // not make those values appear as current device facts.
    await page.evaluate(() =>
      (window as any as { studioTest: Harness }).studioTest.updateDevice({
        connectionState: "disconnected",
      }),
    );
    await expect(dialog.getByText("HW1", { exact: true })).toHaveCount(0);
    await expect(dialog.getByText("-48 dBm", { exact: true })).toHaveCount(0);
    await expect(dialog.getByText("80%", { exact: true })).toHaveCount(0);
    await page.evaluate(
      (info) =>
        (window as any as { studioTest: Harness }).studioTest.updateDevice({
          connectionState: "ready",
          information: info,
        }),
      information("HW2", "second"),
    );
    await expect(dialog.getByText("HW2", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("x1-c582-hw2-p1-1.0.1-r001", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText("HW1", { exact: true })).toHaveCount(0);
    expect(
      await page.evaluate(
        () => (window as any as { studioTest: Harness }).studioTest.requests,
      ),
    ).toHaveLength(0);
  });

  await test.step("old Runtime data stays readable and RSSI expires without reusing a scan value", async () => {
    await clearWorkspace(page);
    await page.clock.install();
    await page.goto("/");
    await page
      .getByRole("button", { name: "设备信息", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "设备信息", exact: true });
    await expect(dialog.getByText("未读取", { exact: true })).toHaveCount(4);
    const info = information("HW2", "live");
    await page.evaluate((info) => {
      info.signal!.observedAtMs = Date.now();
      (window as any as { studioTest: Harness }).studioTest.updateDevice({
        information: info,
      });
    }, info);
    await expect(dialog.getByText("-48 dBm", { exact: true })).toBeVisible();
    await page.clock.fastForward(10_100);
    await expect(dialog.getByText("-48 dBm", { exact: true })).toHaveCount(0);
    await expect(dialog.getByText("HW2", { exact: true })).toBeVisible();
    await page.evaluate(() =>
      (window as any as { studioTest: Harness }).studioTest.disconnect(),
    );
    await expect(dialog.getByText("HW2", { exact: true })).toHaveCount(0);
  });
});
