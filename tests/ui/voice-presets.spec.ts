import { clearWorkspace } from "./support/workspace";
import { test, expect, type Page } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
import { auditLayout } from "./support/visual-audit";

async function enable(page: Page) {
  await page.evaluate(() =>
    (window as unknown as { studioTest: Harness }).studioTest.updateVoice({
      routes: {},
    }),
  );
}
async function setup(page: Page) {
  if (page.url() !== "about:blank") await clearWorkspace(page);
  await page.goto("/");
  await expect(
    page.getByText("已知 16 / 16 个键位", { exact: true }),
  ).toBeVisible();
  await enable(page);
}
const requests = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { studioTest: Harness }).studioTest.requests,
  );

test("Voice presets keep scoped drafts and frozen baselines until review", async ({
  page,
}) => {
  await installRuntime(page, false, 2, false, true);

  await test.step("Voice preset and policy persist as a scoped draft and commit with its key", async () => {
    await setup(page);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page.getByRole("radio", { name: "AhaType 转写" }).check();
    await page.getByLabel("当前模式长按阈值").fill("750");
    await auditLayout(page, "voice-preset-app");
    await page.reload();
    await expect(
      page.getByText("已知 16 / 16 个键位", { exact: true }),
    ).toBeVisible();
    await enable(page);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      page.getByRole("radio", { name: "AhaType 转写" }),
    ).toBeChecked();
    await expect(page.getByLabel("当前模式长按阈值")).toHaveValue("750");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    const sent = (await requests(page))[0];
    expect(sent.mode).toBe(2);
    expect(sent.keys).toHaveLength(1);
    expect(sent.keys[0]).toMatchObject({
      index: 0,
      action: { type: "shortcut", modifiers: [], keyCode: 109 },
    });
    expect(sent.voice).toEqual({
      baseline: null,
      settings: {
        preset: "appTranscription",
        policy: {
          shortPressAhaType: false,
          longPressAhaType: false,
          longPressThresholdMs: 750,
        },
      },
    });
    await page.evaluate(() =>
      (window as unknown as { studioTest: Harness }).studioTest.complete(),
    );
    await page.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(page.getByText("AhaType 转写", { exact: true })).toBeVisible();
  });

  await test.step("Fn is an explicit custom preset and ordinary F19 remains passthrough", async () => {
    await setup(page);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page
      .getByLabel("快捷键方式", { exact: true })
      .selectOption("fnGlobe");
    await auditLayout(page, "voice-preset-fn");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    expect((await requests(page))[0]).toMatchObject({
      voice: { settings: { preset: "fnGlobe" } },
      keys: [{ action: { keyCode: 110 } }],
    });
    await page.evaluate(() =>
      (window as unknown as { studioTest: Harness }).studioTest.complete(),
    );
    await page.getByRole("button", { name: "完成编辑", exact: true }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page.getByLabel("快捷键方式", { exact: true }).selectOption("custom");
    await page.getByLabel("动作类型", { exact: true }).selectOption("shortcut");
    await page.getByLabel("按键 HID 键码", { exact: true }).fill("110");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    expect((await requests(page))[1].voice).toMatchObject({
      baseline: { settings: { preset: "fnGlobe" } },
      settings: { preset: "custom" },
    });
  });

  await test.step("host baseline stays frozen when another client changes the applied policy", async () => {
    await setup(page);
    const route = {
      settings: {
        preset: "custom" as const,
        policy: {
          shortPressAhaType: false,
          longPressAhaType: false,
          longPressThresholdMs: 500,
        },
      },
      action: { type: "shortcut" as const, modifiers: [], keyCode: 4 },
    };
    await page.evaluate(
      (route) =>
        (window as unknown as { studioTest: Harness }).studioTest.updateVoice({
          routes: { "mock-x1": { "2": route } },
        }),
      route,
    );
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page.evaluate(
      (route) =>
        (window as unknown as { studioTest: Harness }).studioTest.updateVoice({
          routes: { "mock-x1": { "2": route } },
        }),
      {
        ...route,
        settings: {
          ...route.settings,
          policy: { ...route.settings.policy, longPressThresholdMs: 1200 },
        },
      },
    );
    await page.getByRole("radio", { name: "AhaType 转写" }).check();
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    expect((await requests(page))[0].voice?.baseline).toEqual(route);
  });

  await test.step("a reviewed host conflict updates only the baseline and requires another explicit write", async () => {
    await setup(page);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page.getByRole("radio", { name: "AhaType 转写" }).check();
    await page.getByLabel("当前模式长按阈值").fill("850");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    const current = {
      settings: {
        preset: "custom" as const,
        policy: {
          shortPressAhaType: false,
          longPressAhaType: false,
          longPressThresholdMs: 500,
        },
      },
      action: { type: "shortcut" as const, modifiers: [], keyCode: 4 },
    };
    await page.evaluate(
      (current) =>
        (window as unknown as { studioTest: Harness }).studioTest.rejectVoice(
          current,
        ),
      current,
    );
    await expect(
      page.getByRole("dialog", { name: "语音预设已变化" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "保留草稿，更新语音基线", exact: true })
      .click();
    expect(await requests(page)).toHaveLength(1);
    await expect(page.getByLabel("当前模式长按阈值")).toHaveValue("850");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    expect((await requests(page))[1].voice).toMatchObject({
      baseline: current,
      settings: {
        preset: "appTranscription",
        policy: { longPressThresholdMs: 850 },
      },
    });
  });
});
