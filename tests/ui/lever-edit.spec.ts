import { clearWorkspace } from "./support/workspace";
import { capture } from "./support/visual-audit";
import { test, expect } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
import type { DeviceInformation } from "../../src/runtime/types";
const original = [
  { bindType: 0, action: [] },
  { bindType: 1, action: [] },
];
const info: DeviceInformation = {
  connectionId: "lever-editor",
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
  lever: { source: "readback", physicalPosition: 0, positions: original },
};
test.beforeEach(async ({ page }) => {
  await installRuntime(page);
  await openWorkspace(page);
});
async function openWorkspace(page: import("@playwright/test").Page) {
  if (page.url() !== "about:blank") await clearWorkspace(page);
  await page.goto("/");
  await page.evaluate(
    (info) =>
      (window as any as { studioTest: Harness }).studioTest.updateDevice({
        information: info,
        leverPosition: 0,
        lever: "automatic",
      }),
    info,
  );
  await page.getByRole("button", { name: "配置拨杆", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "修改", exact: true }),
  ).toBeEnabled();
}

test(
  "Lever edits require current bindings, a matching connection and verified writes",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("native edit records a shortcut, preserves draft across components, and clears only after verified write", async () => {
      await page.keyboard.press("Control+e");
      const upper = page.getByRole("group", {
        name: "位置1：拨杆在上",
        exact: true,
      });
      const lower = page.getByRole("group", {
        name: "位置2：拨杆在下",
        exact: true,
      });
      await upper.getByRole("radio", { name: "快捷键", exact: true }).click();
      await expect(
        lower.getByRole("radio", { name: "不执行", exact: true }),
      ).toHaveAttribute("aria-checked", "true");
      await upper
        .getByRole("button", { name: "录入快捷键", exact: true })
        .click();
      await page.keyboard.press("Control+k");
      await expect(
        upper.getByRole("combobox", { name: "按键", exact: true }),
      ).toHaveValue("14");
      await capture(page, "lever-editor");
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await page.getByRole("tab", { name: "Codex", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeEnabled();
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(
        upper.getByRole("combobox", { name: "按键", exact: true }),
      ).toHaveValue("14");
      await page.getByRole("button", { name: "写入键盘", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "返回", exact: true }),
      ).toBeDisabled();
      const request = await page.evaluate(
        () =>
          (window as any as { studioTest: Harness }).studioTest.leverEdits[0],
      );
      expect(request.baseline).toEqual(original);
      expect(request.positions).toEqual([
        { bindType: 3, action: [0x73, 2, 224, 14] },
        { bindType: 2, action: [] },
      ]);
      await page.evaluate(() =>
        (window as any as { studioTest: Harness }).studioTest.completeLever(),
      );
      await expect(
        page.getByRole("dialog", { name: "拨杆绑定已确认" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "完成编辑", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeVisible();
      const w = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!),
      );
      expect(w.leverDrafts["mock-x1"].dirty).toBe(false);
      expect(w.leverTasks[0].verified).toBe(true);
    });

    await test.step("conflicts review both bindings and readback mismatch retains the draft", async () => {
      await openWorkspace(page);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await page
        .getByRole("radiogroup", { name: "上档动作" })
        .getByRole("radio", { name: "不执行", exact: true })
        .click();
      await page.getByRole("button", { name: "写入键盘", exact: true }).click();
      const external = [
        { bindType: 1, action: [] },
        { bindType: 0, action: [] },
      ];
      await page.evaluate(
        (value) =>
          (window as any as { studioTest: Harness }).studioTest.conflictLever(
            value,
          ),
        external,
      );
      const conflict = page.getByRole("dialog", { name: "键盘当前值已变化" });
      await expect(conflict).toContainText("手动批准 / 自动批准");
      await conflict
        .getByRole("button", { name: "确认覆盖这次读回值", exact: true })
        .click();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as any as { studioTest: Harness }).studioTest.leverEdits
                .length,
          ),
        )
        .toBe(2);
      expect(
        await page.evaluate(
          () =>
            (window as any as { studioTest: Harness }).studioTest.leverEdits[1]
              .baseline,
        ),
      ).toEqual(external);
      await page.evaluate(() =>
        (window as any as { studioTest: Harness }).studioTest.completeLever(
          false,
        ),
      );
      await expect(
        page.getByRole("dialog", { name: "拨杆绑定未确认" }),
      ).toContainText("草稿已保留");
      const w = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!),
      );
      expect(w.leverDrafts["mock-x1"].dirty).toBe(true);
    });

    await test.step("a late read from the previous connection cannot replace the new editor baseline", async () => {
      await openWorkspace(page);
      await page.evaluate(() =>
        (window as any as { studioTest: Harness }).studioTest.delayLeverRead(),
      );
      await page
        .getByRole("button", { name: "重新读取键盘绑定", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "读取中…", exact: true }),
      ).toBeVisible();
      const next = structuredClone(info);
      next.connectionId = "new-connection";
      next.lever!.positions = [
        { bindType: 2, action: [] },
        { bindType: 0, action: [] },
      ];
      await page.evaluate(
        (info) =>
          (window as any as { studioTest: Harness }).studioTest.updateDevice({
            information: info,
          }),
        next,
      );
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
                .leverDrafts["mock-x1"].baseline[0].bindType,
          ),
        )
        .toBe(2);
      await page.evaluate(() =>
        (
          window as any as { studioTest: Harness }
        ).studioTest.releaseLeverRead(),
      );
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(
        page
          .getByRole("radiogroup", { name: "上档动作" })
          .getByRole("radio", { name: "不执行", exact: true }),
      ).toHaveAttribute("aria-checked", "true");
      expect(
        await page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
              .leverDrafts["mock-x1"].baseline,
        ),
      ).toEqual(next.lever!.positions);
    });

    await test.step("a preflight reply from a replacement connection cannot authorize lever writes", async () => {
      await openWorkspace(page);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await page
        .getByRole("radiogroup", { name: "上档动作" })
        .getByRole("radio", { name: "不执行", exact: true })
        .click();
      await page.evaluate(
        (information) => {
          const fixture = (window as unknown as { studioTest: Harness })
            .studioTest;
          fixture.delayLeverRead();
          fixture.leverReadback = { information };
        },
        { ...info, connectionId: "replacement" },
      );
      await page.getByRole("button", { name: "写入键盘", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeVisible();
      await page.evaluate(() =>
        (
          window as unknown as { studioTest: Harness }
        ).studioTest.releaseLeverRead(),
      );
      const state = await page.evaluate(() => ({
        edits: (window as unknown as { studioTest: Harness }).studioTest
          .leverEdits,
        draft: JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
          .leverDrafts["mock-x1"],
      }));
      expect(state.edits).toEqual([]);
      expect(state.draft.dirty).toBe(true);
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeEnabled();
    });
  },
);
