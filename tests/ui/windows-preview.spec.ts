import { clearWorkspace } from "./support/workspace";
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { installRuntime } from "./support/runtime-fixture";

const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Win32" }),
  );
  await installRuntime(page, false, 0, false, true);
  await openWorkspace(page);
});
async function openWorkspace(page: import("@playwright/test").Page) {
  if (page.url() !== "about:blank") await clearWorkspace(page);
  await page.goto("/");
  await expect(
    page.getByText("已知 16 / 16 个键位", { exact: true }),
  ).toBeVisible();
}

test("Windows preview scopes navigation, device writes and local Whisper controls", async ({
  page,
}) => {
  await test.step("Windows navigation and preview scope", async () => {
    await page.getByLabel("更多菜单", { exact: true }).click();
    const menu = page.locator(".menu-popover");
    await expect(menu).toContainText("Windows 预览版");
    await expect(menu).not.toContainText("固件升级");
    await expect(menu).toContainText("语音输入");
    await menu
      .locator("button")
      .filter({ hasText: "关于 AhaKey Studio" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Windows x64 预览版");
    await expect(page.getByRole("dialog")).toContainText(version);
  });

  await test.step("Windows service and Bluetooth settings", async () => {
    await openWorkspace(page);
    await page.getByRole("button", { name: "系统与权限", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "打开 Windows 蓝牙设置",
    );
    await expect(page.getByRole("dialog")).toContainText("后台 Runtime");
    await expect(page.getByRole("dialog")).not.toContainText("拖拽授权");
  });

  await test.step("Windows editing and write request", async () => {
    await openWorkspace(page);
    await page.evaluate(() => (window as any).studioTest.updateVoice({}));
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      page.getByRole("radiogroup", { name: "语音预设" }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "macOS 原生转写" }),
    ).toHaveCount(0);
    await page.getByRole("radio", { name: "本地转写 · F18" }).check();
    await page.getByLabel("按键描述", { exact: true }).fill("Win64");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).studioTest.requests.length),
      )
      .toBe(1);
  });

  await test.step("Windows prepares Whisper explicitly and reuses the voice controls", async () => {
    await openWorkspace(page);
    await page.evaluate(() => {
      const w = window as any;
      w.studioTest.updateAhaType({});
      w.studioTest.updateVoice({ speech: "missing" });
      const invoke = w.__TAURI_INTERNALS__.invoke;
      w.voiceCalls = [];
      w.__TAURI_INTERNALS__.invoke = (command: string, args: any) => {
        if (command === "runtime_voice" && args.method.startsWith("voice."))
          w.voiceCalls.push(args.params);
        return invoke(command, args);
      };
    });
    await page.getByRole("button", { name: /^语音输入，/ }).click();
    const panel = page.getByRole("dialog");
    await expect(panel).toContainText("Windows 本地转写");
    await expect(panel).not.toContainText("Apple Speech");
    await expect(panel).not.toContainText("辅助功能");
    const start = panel.getByRole("button", { name: "开始试录" });
    await expect(start).toBeDisabled();
    await panel.getByRole("button", { name: "下载并准备模型" }).click();
    await page.evaluate(() =>
      (window as any).studioTest.updateVoice({ speech: "granted" }),
    );
    const autoInsert = panel.getByRole("checkbox", {
      name: "按键录音结束后输入到当前文本框",
    });
    await autoInsert.uncheck();
    await autoInsert.check();
    await expect(panel).toContainText("仅实体 Voice 键录音会自动粘贴");
    await start.click();
    await page.evaluate(() =>
      (window as any).studioTest.updateVoice({
        status: "recording",
        sessionId: "test-1",
      }),
    );
    await panel.getByRole("button", { name: "结束录音" }).click();
    await page.evaluate(() =>
      (window as any).studioTest.updateVoice({
        status: "completed",
        text: "测试语音输入",
      }),
    );
    await expect(panel.getByLabel("语音转写结果")).toHaveValue("测试语音输入");
    await panel.getByRole("button", { name: "复制结果" }).click();
    await panel.getByRole("button", { name: "保存录音设置" }).click();
    expect(await page.evaluate(() => (window as any).voiceCalls)).toEqual([
      { action: "permissions", sessionId: null },
      { action: "start", sessionId: null },
      { action: "stop", sessionId: "test-1" },
      { action: "copy", sessionId: "test-1" },
      expect.objectContaining({ autoInsert: true, onDeviceOnly: true }),
    ]);
  });
});
