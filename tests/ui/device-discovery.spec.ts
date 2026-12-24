import { clearWorkspace } from "./support/workspace";
import { test, expect, type Page } from "@playwright/test";
import {
  installDiscoveryRuntime,
  keyboardA as a,
  keyboardB as b,
  type DiscoveryHarness,
} from "./support/discovery-fixture";
import { auditLayout } from "./support/visual-audit";

const picker = (page: Page) =>
  page.getByRole("combobox", { name: "目标设备", exact: true });
async function devices(page: Page, ids: string[]) {
  await page.evaluate(
    (ids) =>
      (
        window as unknown as { discoveryTest: DiscoveryHarness }
      ).discoveryTest.devices(ids),
    ids,
  );
}
const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { discoveryTest: DiscoveryHarness }).discoveryTest
        .calls,
  );
async function openInfo(page: Page) {
  await page
    .getByRole("button", { name: "设备信息", exact: true })
    .first()
    .click();
  return page.getByRole("dialog", { name: "设备信息", exact: true });
}
test.beforeEach(async ({ page }) => {
  await installDiscoveryRuntime(page);
  await openWorkspace(page);
});
async function openWorkspace(page: import("@playwright/test").Page) {
  if (page.url() !== "about:blank") await clearWorkspace(page);
  await page.goto("/");
  await expect(page.locator(".key-value-summary")).toContainText("voice-a");
}

test(
  "Discovery isolates device drafts, evidence and scan results across reconnects",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("later discovery preserves selection and reload; missing selection never silently picks another device", async () => {
      await devices(page, [a, b]);
      await expect(picker(page)).toHaveValue(a);
      await expect(picker(page).locator("option")).toHaveText([
        "AhaKey X1 · 11111111 · 已连接",
        "AhaKey X1 · 22222222 · 已连接",
      ]);
      await picker(page).selectOption(b);
      await expect(page.locator(".key-value-summary")).toContainText("voice-b");
      await devices(page, [b, a]);
      await page.reload();
      await expect(picker(page)).toHaveValue(b);
      await expect(page.locator(".key-value-summary")).toContainText("voice-b");
      await devices(page, [a]);
      await expect(
        page.getByRole("heading", { name: "等待所选键盘" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeDisabled();
      await expect(picker(page)).toHaveValue(b);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "等待所选键盘" }),
      ).toBeVisible();
      await devices(page, [a, b]);
      await expect(page.locator(".key-value-summary")).toContainText("voice-b");
      await devices(page, [a]);
      await picker(page).selectOption(a);
      await expect(page.locator(".key-value-summary")).toContainText("voice-a");
    });

    await test.step("switching devices keeps independent drafts and only writes the selected keyboard", async () => {
      await openWorkspace(page);
      await devices(page, [a, b]);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await page.getByLabel("按键描述", { exact: true }).fill("Draft A");
      await picker(page).selectOption(b);
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
        "voice-b",
      );
      await page.getByLabel("按键描述", { exact: true }).fill("Draft B");
      await picker(page).selectOption(a);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
        "Draft A",
      );
      await picker(page).selectOption(b);
      await page.reload();
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
        "Draft B",
      );
      await page.getByRole("button", { name: "写入键盘", exact: true }).click();
      await expect
        .poll(
          async () =>
            (await calls(page)).filter((c) => c.command === "runtime_keymap")
              .length,
        )
        .toBe(1);
      const sent = (await calls(page)).find(
        (c) => c.command === "runtime_keymap",
      )!.args.request;
      expect(sent.deviceId).toBe(b);
      expect(sent.keys[0].description).toBe("Draft B");
      expect(sent.keys[0].baseline.description).toBe("voice-b");
    });

    await test.step("switching device facts clears the previous keyboard evidence", async () => {
      await openWorkspace(page);
      await devices(page, [a, b]);
      await page.evaluate(
        (id) =>
          (
            window as unknown as { discoveryTest: DiscoveryHarness }
          ).discoveryTest.patch(id, { workMode: 2 }),
        b,
      );
      const dialog = await openInfo(page);
      await expect(dialog.getByText("HW1", { exact: true })).toBeVisible();
      await dialog
        .getByRole("combobox", { name: "选择键盘", exact: true })
        .selectOption(b);
      await expect(dialog.getByText("HW1", { exact: true })).toHaveCount(0);
      await expect(dialog.getByText("HW2", { exact: true })).toBeVisible();
      await expect(dialog.getByText("-65 dBm", { exact: true })).toBeVisible();
      await expect(
        dialog.getByText("Codex，Mode 3", { exact: true }),
      ).toBeVisible();
      await expect(dialog.getByText("41%", { exact: true })).toBeVisible();
      await expect(dialog.getByText("82%", { exact: true })).toHaveCount(0);
      await page.evaluate(
        (id) =>
          (
            window as unknown as { discoveryTest: DiscoveryHarness }
          ).discoveryTest.patch(id, {
            connectionState: "disconnected",
            batteryPercent: null,
            workMode: null,
            information: null,
          }),
        b,
      );
      await expect(dialog.getByText("HW2", { exact: true })).toHaveCount(0);
      await expect(dialog.getByText("-65 dBm", { exact: true })).toHaveCount(0);
    });

    await test.step("rescan reports failure without clearing connected facts or changing voice and approval bindings", async () => {
      await openWorkspace(page);
      await devices(page, [a, b]);
      await picker(page).selectOption(b);
      const dialog = await openInfo(page);
      await expect(dialog.getByText("HW2", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "重新搜索键盘" }).click();
      await expect(
        dialog.getByRole("button", { name: "正在搜索…", exact: true }),
      ).toBeDisabled();
      await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.scan("BLUETOOTH_SCAN_TIMEOUT"),
      );
      await expect(
        dialog.getByText("本次搜索超时，后台会继续尝试。", { exact: true }),
      ).toBeVisible();
      await expect(dialog.getByText("HW2", { exact: true })).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "重新搜索键盘" }),
      ).toBeEnabled();
      const view = await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.snapshot(),
      );
      expect(view.inspection!.snapshot.hooks!.preferences.deviceId).toBe(a);
      expect(view.inspection!.snapshot.voice!.preferences.inputDeviceId).toBe(
        "hid-a",
      );
      const mutations = (await calls(page)).filter((c) =>
        /scan_devices|keymap|configure|connect_device/.test(c.command),
      );
      expect(mutations).toEqual([
        { command: "runtime_scan_devices", args: { generation: 1 } },
      ]);
      await auditLayout(page, "device-discovery");
    });

    await test.step("new Runtime connection releases the old pending scan and ignores its late failure", async () => {
      await openWorkspace(page);
      await page
        .getByRole("button", { name: "系统与权限", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "权限诊断",
        exact: true,
      });
      await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.delayScan(),
      );
      await dialog.getByRole("button", { name: "重新搜索键盘" }).click();
      await expect(
        dialog.getByRole("button", { name: "正在搜索…", exact: true }),
      ).toBeDisabled();
      await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.restart(),
      );
      await expect(
        dialog.getByRole("button", { name: "重新搜索键盘" }),
      ).toBeEnabled();
      await dialog.getByRole("button", { name: "重新搜索键盘" }).click();
      await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.rejectScan(),
      );
      await expect(dialog.getByText("旧搜索连接已中断")).toHaveCount(0);
      await expect(
        dialog.getByRole("button", { name: "正在搜索…", exact: true }),
      ).toBeDisabled();
      await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.scan(),
      );
      await expect(
        dialog.getByRole("button", { name: "重新搜索键盘" }),
      ).toBeEnabled();
      expect(
        (await calls(page))
          .filter((c) => c.command === "runtime_scan_devices")
          .map((c) => c.args.generation),
      ).toEqual([1, 2]);
    });

    await test.step("older Runtime remains readable without a scan command", async () => {
      await openWorkspace(page);
      await page.evaluate(() =>
        (
          window as unknown as { discoveryTest: DiscoveryHarness }
        ).discoveryTest.legacy(),
      );
      const dialog = await openInfo(page);
      await expect(
        dialog.getByText("当前后台未提供搜索状态。", { exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "重新搜索键盘" }),
      ).toBeDisabled();
      await expect(dialog.getByText("HW1", { exact: true })).toBeVisible();
    });
  },
);
