import { clearWorkspace } from "./support/workspace";
import { test, expect, type Page } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
import { auditLayout } from "./support/visual-audit";
async function setup(page: Page, consumer = false, capable = true) {
  await page.goto("/");
  await expect(
    page.getByText("已知 16 / 16 个键位", { exact: true }),
  ).toBeVisible();
  if (consumer) {
    await page.evaluate(() => {
      const value = JSON.parse(sessionStorage.getItem("runtime-fixture")!);
      for (const source of [
        value.document.readback,
        value.document.configuration,
      ])
        source.modes.find(
          (m: { mode: number }) => m.mode === 2,
        ).keys[0].action = { type: "consumer", usage: 207 };
      sessionStorage.setItem("runtime-fixture", JSON.stringify(value));
    });
    await page.reload();
    await expect(
      page.getByText("已知 16 / 16 个键位", { exact: true }),
    ).toBeVisible();
  }
  await page.evaluate((capable) => {
    (window as unknown as { studioTest: Harness }).studioTest.updateDevice({
      information: {
        connectionId: "connection-a",
        firmware: {
          status: "reported",
          catalogKey: "fixture",
          version: "1",
          hardwareRevision: "HW2",
          protocolProfile: "p1",
        },
        capabilities: {
          configurationReadback: "supported",
          k1Routes: "supported",
          ...(capable ? { consumerRoutes: "supported" as const } : {}),
          oledResources: "supported",
        },
        signal: null,
      },
    });
  }, capable);
}
test("Voice consumer support, readback and overrides stay scoped to the selected key", async ({
  page,
}) => {
  await installRuntime(page, false, 2, false, true);

  await test.step("system dictation writes only the selected mode and Voice key with its observed baseline", async () => {
    await setup(page);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page.getByLabel("动作类型").selectOption("consumer");
    await expect(
      page.getByText(
        "交给 macOS 系统听写，Studio 不启动录音。仅更改当前模式的 Voice 键。",
      ),
    ).toBeVisible();
    await auditLayout(page, "voice-consumer-editor");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    const requests = await page.evaluate(
      () => (window as unknown as { studioTest: Harness }).studioTest.requests,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      mode: 2,
      keys: [
        {
          index: 0,
          action: { type: "consumer", usage: 207 },
          baseline: {
            kind: "observed",
            action: { type: "shortcut", keyCode: 4 },
          },
        },
      ],
    });
    expect(requests[0].keys).toHaveLength(1);
    await page.evaluate(() =>
      (window as unknown as { studioTest: Harness }).studioTest.complete(),
    );
    await page.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(
      page.getByText("系统听写", { exact: true }).last(),
    ).toBeVisible();
  });

  await test.step("readback shows Consumer instead of disabled and preserves it when switching to F18", async () => {
    await clearWorkspace(page);
    await setup(page, true);
    await expect(
      page.getByText("系统听写", { exact: true }).last(),
    ).toBeVisible();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(page.getByLabel("动作类型")).toHaveValue("consumer");
    await page.getByLabel("动作类型").selectOption("shortcut");
    await page.getByLabel("按键 HID 键码", { exact: true }).fill("109");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    const requests = await page.evaluate(
      () => (window as unknown as { studioTest: Harness }).studioTest.requests,
    );
    expect(requests[0].keys[0]).toMatchObject({
      action: { type: "shortcut", keyCode: 109 },
      baseline: { kind: "observed", action: { type: "consumer", usage: 207 } },
    });
  });

  await test.step("old Runtime capability alone cannot enable Consumer and ordinary keys never offer it", async () => {
    await clearWorkspace(page);
    await setup(page, false, false);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      page.getByRole("option", { name: "系统听写", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "返回", exact: true }).click();
    // A capable Runtime must still restrict Consumer to Voice/index 0.
    await setup(page, false, true);
    await page.getByRole("button", { name: /Key 2/ }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      page.getByRole("option", { name: "系统听写", exact: true }),
    ).toHaveCount(0);
  });
});
