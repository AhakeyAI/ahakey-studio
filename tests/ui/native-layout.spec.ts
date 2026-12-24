import { clearWorkspace } from "./support/workspace";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";

import { installRuntime, type Harness } from "./support/runtime-fixture";

test("Connected workspace keeps canvas, inspector and appearance usable at desktop widths", async ({
  page,
}) => {
  await test.step("canvas selection shares the mode and key with the editor without writing on navigation", async () => {
    await installRuntime(page);
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/");
    await expect(
      page.getByRole("tab", { name: "Claude", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await capture(page, "native-workspace");
    await page.getByRole("tab", { name: "Claude", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("tab", { name: "GrokBuild", exact: true }),
    ).toBeFocused();
    await page
      .getByRole("button", { name: "Key 3，拒绝键", exact: true })
      .click();
    await expect(
      page.getByRole("complementary", { name: "配置检查器" }),
    ).toContainText("Key 3");
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page
      .getByRole("combobox", { name: "按键", exact: true })
      .selectOption("5");
    await page.getByRole("tab", { name: "Codex", exact: true }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      page.getByRole("combobox", { name: "按键", exact: true }),
    ).toHaveValue("4");
    await page.getByRole("tab", { name: "GrokBuild", exact: true }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      page.getByRole("combobox", { name: "按键", exact: true }),
    ).toHaveValue("5");
    expect(
      await page.evaluate(() => (window as any).studioTest.requests),
    ).toHaveLength(0);
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();

    const requests = await page.evaluate(
      () => (window as any).studioTest.requests,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      mode: 1,
      keys: [{ index: 2, action: { keyCode: 5 } }],
    });
  });

  await test.step("canvas and inspector fit the minimum desktop width", async () => {
    await clearWorkspace(page);

    await page.setViewportSize({ width: 900, height: 640 });
    await page.goto("/");
    const canvas = page.getByRole("region", { name: "键盘配置画布" });
    for (const name of [
      "Key 1，Voice 键",
      "Key 4，提交键",
      "LCD 屏幕",
      "灯条与亮度",
    ]) {
      const bounds = await canvas
        .getByRole("button", { name, exact: true })
        .boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(900);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(900);
    await capture(page, "native-compact");
  });

  await test.step("native appearance and tool status are available without writing to hardware", async () => {
    await clearWorkspace(page);

    await page.setViewportSize({ width: 1180, height: 712 });
    await page.goto("/");
    await page.getByRole("button", { name: "设备信息", exact: true }).click();
    await expect(page.locator(".hook-row")).toHaveCount(4);
    await page
      .locator(".hook-row summary")
      .filter({ hasText: "Codex" })
      .click();
    await expect(
      page.getByRole("region", { name: "Codex 接入" }),
    ).toBeVisible();
    await page
      .locator(".hook-row summary")
      .filter({ hasText: "Codex" })
      .click();
    await capture(page, "studio-device");
    await page.keyboard.press("Escape");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByRole("tab", { name: "Codex" }).click();
    await page.getByRole("button", { name: "灯条与亮度" }).click();
    await expect(page.locator(".light-summary dt")).toHaveCount(9);
    await capture(page, "studio-dark");
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest.requests,
      ),
    ).toEqual([]);
  });
});

test("Offline workspace supports help, keyboard access and native previews", async ({
  page,
}) => {
  await test.step("help, capability notices and keyboard access work without a Runtime", async () => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "连接你的 AhaKey" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "帮助中心", exact: true }).click();
    const help = page.getByRole("dialog", {
      name: "AhaKey Studio 帮助中心",
      exact: true,
    });
    await expect(help).toBeVisible();
    await help.getByRole("button", { name: "LCD 屏幕", exact: true }).click();
    await expect(help).toContainText("160 × 80");
    await capture(page, "native-help");
    await page.keyboard.press("Escape");
    await expect(help).not.toBeVisible();
    await page.getByRole("button", { name: /^语音输入/ }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "请连接支持语音输入的新版 Runtime",
    );
    await expect(
      page.getByRole("textbox", { name: "语音转写结果" }),
    ).toHaveValue("");
    await page.keyboard.press("Escape");
    await page.getByLabel("更多菜单", { exact: true }).click();
    await page.getByRole("button", { name: /固件升级/ }).click();
    await expect(page.getByRole("dialog")).toContainText("USB 固件升级");
    await page.keyboard.press("Escape");
    await capture(page, "native-disconnected");
  });

  await test.step("Build 809 canvas geometry, previews and local mode names", async () => {
    await clearWorkspace(page);
    await page.setViewportSize({ width: 1180, height: 712 });
    await page.goto("/");
    const board = page.locator(".keyboard-board");
    const frame = await board.boundingBox();
    expect(frame?.x).toBeCloseTo(24, 0);
    expect(frame?.width).toBeCloseTo(742, 0);
    expect(frame!.width / frame!.height).toBeCloseTo(109 / 54, 3);
    expect((await page.locator(".studio-inspector").boundingBox())?.width).toBe(
      390,
    );
    await expect(board.locator(".light-track i")).toHaveCount(9);
    await expect(board.locator("img")).toHaveJSProperty("complete", true);
    expect(
      await board
        .locator("img")
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);
    await capture(page, "studio-205");
    const tab = page.getByRole("tab", { name: "Codex" });
    await tab.dblclick();
    const name = page.getByRole("textbox", { name: "模式名称" });
    await name.fill("Test");
    await name.press("Escape");
    await expect(tab).toBeVisible();
    await tab.focus();
    await tab.press("F2");
    await name.fill("Review");
    await name.press("Enter");
    await page.reload();
    await page.getByRole("tab", { name: "Review" }).click();
    await expect(board.locator("img")).toHaveAttribute(
      "src",
      "/DefaultOLED/codex.gif",
    );
    await page.getByRole("button", { name: "模式与待机" }).click();
    await expect(page.locator(".studio-inspector")).toContainText("待机时间");
    await page.getByRole("button", { name: "LCD 屏幕", exact: true }).click();
    await expect(page.locator(".studio-inspector")).toContainText("160 × 80");
    await capture(page, "studio-lcd");
  });
});

test("editor follows hardware mode changes and reconnect while preserving per-mode drafts", async ({
  page,
}) => {
  await installRuntime(page, false, 2);
  await page.goto("/");
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const key = page.getByRole("combobox", { name: "按键", exact: true });
  const update = (patch: Parameters<Harness["updateDevice"]>[0]) =>
    page.evaluate(
      (patch) =>
        (window as unknown as { studioTest: Harness }).studioTest.updateDevice(
          patch,
        ),
      patch,
    );
  await expect(tab("Codex")).toHaveAttribute("aria-selected", "true");
  await tab("GrokBuild").click();
  await page.getByRole("button", { name: "修改", exact: true }).click();
  await key.selectOption("5");
  await update({ batteryPercent: 76, lever: "automatic" });
  await expect(tab("GrokBuild")).toHaveAttribute("aria-selected", "true");
  await update({ workMode: 3 });
  await expect(tab("custom")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".selection-status")).toContainText("Mode 4");
  await update({ workMode: 1 });
  await expect(tab("GrokBuild")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "修改", exact: true }).click();
  await expect(key).toHaveValue("5");
  await expect(page.locator(".inspector-heading")).toContainText("未写入");
  await update({ connectionState: "disconnected", workMode: null });
  await expect(tab("GrokBuild")).toHaveAttribute("aria-selected", "true");
  await update({ connectionState: "ready", workMode: 2 });
  await expect(tab("Codex")).toHaveAttribute("aria-selected", "true");
  await tab("GrokBuild").click();
  await page.getByRole("button", { name: "修改", exact: true }).click();
  await expect(key).toHaveValue("5");
  expect(
    await page.evaluate(
      () => (window as unknown as { studioTest: Harness }).studioTest.requests,
    ),
  ).toEqual([]);
});

test("switching the island in the Mac toolbar does not change keyboard settings", async ({
  page,
}) => {
  await installRuntime(page);
  await page.goto("/");
  test.skip(
    !(await page.evaluate(() => /Mac/.test(navigator.platform))),
    "macOS only",
  );
  await page.getByLabel("更多菜单", { exact: true }).click();
  await page.getByRole("button", { name: "关闭灵动岛" }).click();
  await page.getByLabel("更多菜单", { exact: true }).click();
  await page.getByRole("button", { name: "开启灵动岛" }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { studioTest: Harness }).studioTest.requests,
    ),
  ).toEqual([]);
});
