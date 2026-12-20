import { test, expect } from "@playwright/test";
import { installRuntime } from "./support/runtime-fixture";

test("opening device information starts on its title and Tab still highlights controls", async ({
  page,
}) => {
  await installRuntime(page);
  await page.goto("/");
  const opener = page.getByRole("button", { name: "设备信息", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "设备信息", exact: true });
  await expect(
    dialog.getByRole("heading", { name: "设备信息", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  for (const name of [
    "Claude Code",
    "GrokBuild / Cursor",
    "Codex",
    "Kimi Code",
  ]) {
    const row = dialog.locator(".hook-row summary").filter({ hasText: name });
    await expect(row).toBeFocused();
    await expect(row).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Tab");
  }
  await expect(
    dialog.locator("summary").filter({ hasText: "添加状态同步工具" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  const capabilities = dialog
    .locator("summary")
    .filter({ hasText: "功能支持情况" });
  await expect(capabilities).toBeFocused();
  await expect(capabilities).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  const identifier = dialog.locator("summary").filter({ hasText: "设备标识" });
  await expect(identifier).toBeFocused();
  await expect(identifier).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("heading", { name: "设备信息", exact: true }),
  ).toBeFocused();
});
