import { clearWorkspace } from "./support/workspace";
import { auditLayout } from "./support/visual-audit";
import { test, expect } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
test.beforeEach(async ({ page }) => {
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

test("Editing reads accept only current device and component replies across cancellation", async ({
  page,
}) => {
  await test.step("entering editing first reads exactly the selected key and freezes its fresh baseline", async () => {
    await page.evaluate(() => {
      const h = (window as unknown as { studioTest: Harness }).studioTest;
      h.externalKey(0, 0, "Fresh voice");
      h.holdComponentRead();
    });
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(page.getByLabel("按键描述", { exact: true })).toHaveCount(0);
    await expect(
      page.getByText("正在读取当前按键…", { exact: true }),
    ).toBeVisible();
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.finishComponentRead(),
    );
    await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
      "Fresh voice",
    );
    await auditLayout(page, "component-key-read");
    await page.getByLabel("按键描述", { exact: true }).fill("Mine");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    const h = await page.evaluate(() => ({
      reads: (window as unknown as { studioTest: Harness }).studioTest
        .componentReads,
      requests: (window as unknown as { studioTest: Harness }).studioTest
        .requests,
    }));
    expect(h.reads).toEqual([
      { deviceId: "mock-x1", target: { type: "key", mode: 0, index: 0 } },
    ]);
    expect(h.requests[0].keys[0].baseline).toMatchObject({
      description: "Fresh voice",
    });
  });

  await test.step("unsupported target retains other keys and keeps the existing draft", async () => {
    await openWorkspace(page);
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page.getByLabel("按键描述", { exact: true }).fill("Keep draft");
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.holdComponentRead(),
    );
    await page
      .getByRole("button", { name: "从设备读取当前按键", exact: true })
      .click();
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.finishComponentRead("UNSUPPORTED_CONFIGURATION"),
    );
    await expect(
      page.getByText("当前设备固件不支持当前按键读回。", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("已知 15 / 16 个键位", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
      "Keep draft",
    );
    await page
      .getByRole("button", { name: "Key 2，批准键", exact: true })
      .click();
    await expect(
      page.getByText("当前设备固件不支持当前按键读回。", { exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".key-value-summary")).toContainText("approve");
  });

  await test.step("brightness editing reads brightness without requesting a keyboard mode", async () => {
    await openWorkspace(page);
    await page.getByRole("button", { name: "灯条与亮度", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "从设备读取亮度", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(page.getByLabel("全局亮度", { exact: true })).toHaveValue(
      "75",
    );
    await auditLayout(page, "component-brightness-read");
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest
            .componentReads,
      ),
    ).toEqual([{ deviceId: "mock-x1", target: { type: "brightness" } }]);
  });

  await test.step("cancel a pending read, switch keys and immediately save the next edit", async () => {
    await openWorkspace(page);
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.holdComponentRead(),
    );
    const edit = page.getByRole("button", { name: "修改", exact: true });
    await edit.click();
    const cancel = page.getByRole("button", { name: "取消读取", exact: true });
    await expect(cancel).toBeVisible();
    expect(
      await cancel.evaluate(
        (element) =>
          element.clientWidth >= element.scrollWidth &&
          element.clientHeight >= element.scrollHeight,
      ),
    ).toBe(true);
    await cancel.click();
    await expect(cancel).toHaveCount(0);
    await page
      .getByRole("button", { name: "Key 2，批准键", exact: true })
      .click();
    await edit.click();
    await page.getByLabel("按键描述", { exact: true }).fill("After cancel");
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    const requests = await page.evaluate(
      () => (window as unknown as { studioTest: Harness }).studioTest.requests,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0].keys[0].index).toBe(1);
  });

  await test.step("changing component abandons pending edit entry without applying its late result", async () => {
    await openWorkspace(page);
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.holdComponentRead(),
    );
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await page
      .getByRole("button", { name: "Key 2，批准键", exact: true })
      .click();
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.finishComponentRead(),
    );
    await expect(page.locator(".key-value-summary")).toContainText("approve");
    await expect(page.getByLabel("按键描述", { exact: true })).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest.requests,
      ),
    ).toEqual([]);
  });

  for (const [outcome, message] of [
    ["replaced", "本次读取已被新的设备操作替换，请重新读取。"],
    ["cancelled", "已取消读取。"],
  ] as const) {
    await test.step(`Runtime ${outcome} the pending read before editing`, async () => {
      await openWorkspace(page);
      await page.evaluate(() =>
        (
          window as unknown as { studioTest: Harness }
        ).studioTest.holdComponentRead(),
      );
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "取消读取", exact: true }),
      ).toBeVisible();
      await page.evaluate(
        (outcome) =>
          (
            window as unknown as { studioTest: Harness }
          ).studioTest.interruptComponentRead(outcome),
        outcome,
      );
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveCount(0);
    });
  }
});
