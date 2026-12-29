import { clearWorkspace } from "./support/workspace";
import { auditLayout } from "./support/visual-audit";
import { test, expect, type Page } from "@playwright/test";
import { installRuntime, type Harness } from "./support/runtime-fixture";
const key = (page: Page) =>
  page.getByRole("combobox", { name: "按键", exact: true });
const modify = (page: Page) =>
  page.getByRole("button", { name: "修改", exact: true }).click();
const write = (page: Page) =>
  page.getByRole("button", { name: "写入键盘", exact: true }).click();
const requests = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { studioTest: Harness }).studioTest.requests,
  );
const finish = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { studioTest: Harness }).studioTest.complete(),
  );

test(
  "Single-key edits preserve drafts and verify reviewed conflicts before writing",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("view precedes editing and switching components preserves drafts", async () => {
      await installRuntime(page);
      await page.goto("/");
      await expect(
        page.getByText("已知 16 / 16 个键位", { exact: true }),
      ).toBeVisible();
      await expect(key(page)).toHaveCount(0);
      await modify(page);
      await expect(key(page)).toHaveValue("4");
      await key(page).selectOption("5");
      await page.getByLabel("按键描述", { exact: true }).fill("Speak");
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(key(page)).toHaveCount(0);
      await expect(page.locator(".key-value-summary")).toContainText("voice");
      await modify(page);
      await expect(key(page)).toHaveValue("5");
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
        "Speak",
      );
      await page
        .getByRole("button", { name: "Key 2，批准键", exact: true })
        .click();
      await expect(key(page)).toHaveCount(0);
      await modify(page);
      await expect(key(page)).toHaveValue("4");
      await page.reload();
      await modify(page);
      await expect(key(page)).toHaveValue("5");
      expect(await requests(page)).toEqual([]);
      await auditLayout(page, "keymap-populated");
    });

    await test.step("Command E starts editing and retains the initial baseline even before the first keystroke", async () => {
      await clearWorkspace(page);
      await page.goto("/");
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeEnabled();
      await page.getByRole("tab", { name: "Claude", exact: true }).focus();
      await page.keyboard.press("Meta+e");
      await expect(key(page)).toHaveValue("4");
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.externalKey(
          0,
          0,
          "External",
        ),
      );
      await page
        .getByRole("button", { name: "刷新已知键位", exact: true })
        .click();
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
        "voice",
      );
      await key(page).selectOption("5");
      await write(page);
      await expect(
        page.getByRole("dialog", { name: "键盘当前值已变化" }),
      ).toContainText("External");
      expect(await requests(page)).toEqual([]);
    });

    await test.step("writing one key does not submit another key's draft and recovers after reload", async () => {
      await editKey(page);
      await key(page).selectOption("5");
      await page
        .getByRole("button", { name: "Key 2，批准键", exact: true })
        .click();
      await modify(page);
      await page.getByLabel("按键描述", { exact: true }).fill("Accept");
      await write(page);
      expect((await requests(page))[0].keys).toMatchObject([
        { index: 1, description: "Accept" },
      ]);
      await page.reload();
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeDisabled();
      await finish(page);
      await modify(page);
      await expect(key(page)).toHaveValue("5");
      await expect(page.locator(".inspector-heading")).toContainText("未写入");
      expect(await requests(page)).toHaveLength(1);
    });

    await test.step("disconnect keeps local edits and disables writes", async () => {
      await editKey(page);
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.disconnect(),
      );
      await key(page).selectOption("6");
      await expect(
        page.getByRole("button", { name: "写入键盘", exact: true }),
      ).toBeDisabled();
      expect(await requests(page)).toEqual([]);
    });

    await test.step("a keyboard reconnect during preflight invalidates the write but preserves the draft", async () => {
      await editKey(page);
      await key(page).selectOption("5");
      await page.evaluate(() => {
        const w = window as any;
        const api = w.__TAURI_INTERNALS__;
        const invoke = api.invoke;
        api.invoke = async (command: string, args: unknown) => {
          if (command !== "runtime_configuration") return invoke(command, args);
          api.invoke = invoke;
          const old = await invoke(command, args);
          await new Promise<void>((resolve) => {
            w.finishPreflight = resolve;
          });
          return old;
        };
      });
      await write(page);
      await page.evaluate(() => {
        (window as any).studioTest.updateDevice({
          connectionState: "disconnected",
        });
      });
      const offline = page.getByText("设备尚未就绪，可以继续编辑本地草稿。");
      await expect(offline).toBeVisible();
      await page.evaluate(() => {
        (window as any).studioTest.updateDevice({ connectionState: "ready" });
      });
      await expect(offline).toBeHidden();
      await page.evaluate(() => (window as any).finishPreflight());
      await expect(key(page)).toHaveValue("5");
      expect(await requests(page)).toEqual([]);
      await write(page);
      await expect.poll(async () => (await requests(page)).length).toBe(1);
    });

    await test.step("single-key write freezes action and description and offers continue or finish", async () => {
      await editKey(page);
      await key(page).selectOption("5");
      await page.getByLabel("按键描述", { exact: true }).fill("Speak");
      await write(page);
      await expect(key(page)).toBeDisabled();
      await expect(page.getByLabel("按键描述", { exact: true })).toBeDisabled();
      const sent = await requests(page);
      expect(sent).toHaveLength(1);
      expect(sent[0].keys).toEqual([
        {
          index: 0,
          action: { type: "shortcut", modifiers: [], keyCode: 5 },
          description: "Speak",
          baseline: {
            kind: "observed",
            action: { type: "shortcut", modifiers: [], keyCode: 4 },
            description: "voice",
          },
        },
      ]);
      await finish(page);
      await expect(
        page.getByRole("dialog", { name: "写入并读回成功" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "继续编辑", exact: true }).click();
      await expect(key(page)).toBeEnabled();
      await expect(
        page.getByRole("button", { name: "写入键盘", exact: true }),
      ).toBeDisabled();
      await page.getByLabel("按键描述", { exact: true }).fill("Talk");
      await write(page);
      await finish(page);
      await page.getByRole("button", { name: "完成编辑", exact: true }).click();
      await expect(key(page)).toHaveCount(0);
      await expect(page.locator(".key-value-summary")).toContainText("Talk");
    });

    await test.step("fresh cache conflict can adopt hardware without writing or changing other drafts", async () => {
      await editKey(page);
      await key(page).selectOption("5");
      await page.evaluate(() =>
        (window as unknown as { studioTest: Harness }).studioTest.externalKey(
          0,
          0,
          "External",
        ),
      );
      await write(page);
      const dialog = page.getByRole("dialog", { name: "键盘当前值已变化" });
      await expect(dialog).toContainText("External");
      await auditLayout(page, "keymap-conflict");
      await dialog
        .getByRole("button", { name: "采用这次读回值", exact: true })
        .click();
      await expect(key(page)).toHaveValue("4");
      await expect(page.getByLabel("按键描述", { exact: true })).toHaveValue(
        "External",
      );
      await expect(
        page.getByRole("button", { name: "写入键盘", exact: true }),
      ).toBeDisabled();
      expect(await requests(page)).toEqual([]);
    });

    await test.step("Runtime conflict receipt can be reviewed and resubmitted against precisely that value", async () => {
      await editKey(page);
      await key(page).selectOption("5");
      await write(page);
      await page.evaluate(() =>
        (
          window as unknown as { studioTest: Harness }
        ).studioTest.rejectWithConflict("Changed again"),
      );
      const dialog = page.getByRole("dialog", { name: "键盘当前值已变化" });
      await expect(dialog).toContainText("Changed again");
      await dialog
        .getByRole("button", { name: "确认修改", exact: true })
        .click();
      await expect.poll(async () => (await requests(page)).length).toBe(2);
      const sent = await requests(page);
      expect(sent[1].keys[0].baseline).toMatchObject({
        kind: "observed",
        description: "Changed again",
      });
      expect(sent[1].keys[0].description).toBe("voice");
      expect(sent[1].operationId).not.toBe(sent[0].operationId);
      await finish(page);
      await expect(
        page.getByRole("dialog", { name: "写入并读回成功" }),
      ).toBeVisible();
    });
  },
);

test("legacy overwrite requires confirmation and ACK-only completion keeps the draft", async ({
  page,
}) => {
  await installRuntime(page, false, 0, true);
  await page.goto("/");
  await modify(page);
  await key(page).selectOption("5");
  await write(page);
  const dialog = page.getByRole("dialog", { name: "当前键位尚未核对" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "返回读取", exact: true }),
  ).toBeFocused();
  expect(await requests(page)).toEqual([]);
  await dialog
    .getByRole("button", { name: "确认覆盖此按键", exact: true })
    .click();
  await expect.poll(async () => (await requests(page)).length).toBe(1);
  await page.evaluate(() =>
    (window as unknown as { studioTest: Harness }).studioTest.complete(false),
  );
  await expect(
    page.getByRole("dialog", { name: "已获确认，尚未读回" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(page.locator(".inspector-heading")).toContainText("未写入");
});

async function editKey(page: Page) {
  await clearWorkspace(page);
  await page.goto("/");
  await modify(page);
}

test("lost acknowledgements recover by original ID and delayed reads cannot undo a pause", async ({
  page,
}) => {
  await installRuntime(page);
  await page.goto("/");
  await modify(page);
  await key(page).selectOption("5");
  await page.evaluate(() => {
    const w = window as any;
    const api = w.__TAURI_INTERNALS__;
    const invoke = api.invoke;
    w.lookups = [];
    api.invoke = async (command: string, args: any) => {
      if (command === "runtime_keymap") {
        w.studioTest.requests.push(args.request);
        if (w.studioTest.requests.length === 1)
          throw { message: "未受理", outcomeUnknown: false };
        throw { message: "应答超时", outcomeUnknown: true };
      }
      if (command === "runtime_operation") {
        w.lookups.push(args.operationId);
        return new Promise((resolve, reject) => {
          w.expire = () => reject({ message: "查询超时" });
          w.staleResult = () =>
            resolve({
              operationId: args.operationId,
              deviceId: "mock-x1",
              status: "failed",
              progress: 0,
              effect: "none",
              errorCode: "DEVICE_TIMEOUT",
            });
        });
      }
      return invoke(command, args);
    };
  });
  await write(page);
  await expect(key(page)).toBeEnabled();
  await expect(page.getByText("未受理", { exact: true })).toBeVisible();
  await write(page);
  await expect.poll(() => requests(page)).toHaveLength(2);
  const { operationId, deviceId } = (await requests(page))[1];
  await expect
    .poll(() => page.evaluate(() => (window as any).lookups))
    .toEqual([operationId]);
  await page.evaluate(
    (operation) => {
      (window as any).studioTest.publishCapabilities([], {
        operations: [operation],
      });
    },
    {
      operationId,
      deviceId,
      status: "paused",
      effect: "unknown",
      progress: 0.5,
      errorCode: "CONFIGURATION_PAUSED",
    },
  );
  const saved = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!).tasks[0]
          .status,
    );
  await expect.poll(saved).toBe("paused");
  await page.evaluate(() => (window as any).expire());
  await expect(key(page)).toBeEnabled();
  expect(await saved()).toBe("paused");
  expect(await requests(page)).toHaveLength(2);

  await key(page).selectOption("6");
  await write(page);
  await expect.poll(saved).toBe("uncertain");
  await page.evaluate(() => (window as any).studioTest.disconnect());
  await expect(
    page.getByText("设备尚未就绪，可以继续编辑本地草稿。"),
  ).toBeVisible();
  await page.evaluate(() => (window as any).staleResult());
  expect(await saved()).toBe("uncertain");
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!).tasks[0]
            .message,
      ),
    )
    .toBe("任务不存在");
  expect(await saved()).toBe("uncertain");
  expect(await requests(page)).toHaveLength(3);
});
