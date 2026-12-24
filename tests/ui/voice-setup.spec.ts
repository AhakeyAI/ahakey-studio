import { clearWorkspace } from "./support/workspace";
import { test, expect } from "@playwright/test";
import {
  installVoiceSetup,
  openVoiceSetup,
  readVoicePlan,
  type SetupHarness,
} from "./support/voice-setup-fixture";
import { auditLayout } from "./support/visual-audit";
import type { Harness } from "./support/runtime-fixture";

test(
  "First use requires explicit permissions, listener activation and preservation of local preferences",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("first-use enable updates advanced settings without losing a local language draft", async () => {
      await installVoiceSetup(page);
      await page.getByLabel("识别语言").selectOption("ja-JP");
      const setup = await readVoicePlan(page);
      await expect(setup.getByRole("row")).toHaveCount(5);
      await setup.getByRole("table").scrollIntoViewIfNeeded();
      await auditLayout(page, "voice-first-use");
      const enable = setup.getByRole("button", {
        name: "按读取方案启用语音键",
      });
      await enable.scrollIntoViewIfNeeded();
      await expect(enable).toBeInViewport();
      await enable.click();
      await expect(
        setup.getByText(/四模式方案已保存，语音键处理已开启/),
      ).toBeVisible();
      await expect(
        page.getByLabel("启用 Voice 键录音", { exact: true }),
      ).toBeChecked();
      await expect(page.getByLabel("输入设备", { exact: true })).toHaveValue(
        "hid-b",
      );
      await expect(page.getByLabel("录音方式")).toHaveValue("combined");
      await expect(page.getByLabel("识别语言")).toHaveValue("ja-JP");
      await page.getByRole("button", { name: "保存录音设置" }).click();
      const result = await page.evaluate(() => {
        const w = window as unknown as {
          studioTest: Harness;
          voiceSetup: SetupHarness;
        };
        return {
          reads: w.studioTest.componentReads,
          writes: w.studioTest.requests,
          requests: w.voiceSetup.requests,
        };
      });
      expect(result.reads).toEqual(
        [0, 1, 2, 3].map((mode) => ({
          deviceId: "mock-x1",
          target: { type: "key", mode, index: 0 },
        })),
      );
      expect(result.writes).toEqual([]);
      expect(result.requests.at(-1)).toMatchObject({
        method: "voice.configure",
        params: {
          enabled: true,
          inputDeviceId: "hid-b",
          trigger: "combined",
          locale: "ja-JP",
        },
      });
    });

    await test.step("permissions gate App transcription and copying does not require accessibility", async () => {
      await clearWorkspace(page);
      await openVoiceSetup(page);
      await page.evaluate(() =>
        (
          window as unknown as { voiceSetup: SetupHarness }
        ).voiceSetup.updateVoice({
          microphone: "denied",
          speech: "denied",
          accessibility: false,
        }),
      );
      const setup = await readVoicePlan(page);
      const enable = setup.getByRole("button", {
        name: "按读取方案启用语音键",
      });
      await expect(enable).toBeDisabled();
      await setup.getByRole("button", { name: "请求麦克风与语音权限" }).click();
      await expect(enable).toBeDisabled();
      await page.evaluate(() =>
        (
          window as unknown as { voiceSetup: SetupHarness }
        ).voiceSetup.updateVoice({
          microphone: "granted",
          speech: "granted",
        }),
      );
      await expect(enable).toBeDisabled();
      await setup.getByLabel("将转写文字输入当前窗口").uncheck();
      await expect(enable).toBeEnabled();
      await page.evaluate(() =>
        (
          window as unknown as { voiceSetup: SetupHarness }
        ).voiceSetup.permission("denied"),
      );
      await expect(enable).toBeDisabled();
      await setup.getByRole("button", { name: "输入监控设置" }).click();
      await page.evaluate(() =>
        (
          window as unknown as { voiceSetup: SetupHarness }
        ).voiceSetup.permission("granted"),
      );
      await enable.click();
      await expect(enable).toBeDisabled();
      const state = await page.evaluate(() => {
        const h = (window as unknown as { voiceSetup: SetupHarness })
          .voiceSetup;
        return { requests: h.requests, settings: h.settings };
      });
      expect(state.settings).toEqual(["inputMonitoring"]);
      expect(state.requests).toContainEqual({
        method: "voice.control",
        params: { action: "permissions", sessionId: null },
      });
      expect(state.requests.at(-1)).toMatchObject({
        method: "voice.setup",
        params: {
          action: "activate",
          autoInsert: false,
          inputDeviceId: "hid-b",
        },
      });
    });

    await test.step("an authorized but disabled listener is handled separately from a missing permission", async () => {
      await clearWorkspace(page);
      await openVoiceSetup(page);
      const setup = page.getByRole("region", { name: "首次配置语音键" });
      await page.evaluate(() =>
        (window as any).voiceSetup.listener("disabled"),
      );
      await expect(
        setup.getByRole("button", { name: "启用并重启后台" }),
      ).toBeEnabled();
      await expect(setup).not.toContainText("先开启输入监控");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "新手引导", exact: true }).click();
      await page.getByRole("button", { name: "语音与权限" }).click();
      await expect(setup).toHaveCount(0);
      await page.evaluate(() =>
        (window as any).voiceSetup.listener("listening"),
      );
      await expect(setup.getByLabel("首次配置输入设备")).toHaveValue(
        "hid-unique",
      );
      await setup.getByRole("button", { name: "读取四模式语音方案" }).click();
      await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
      await expect(setup).toContainText("语音键处理已开启");
      const progress = page.getByRole("list", { name: "按键语音配置进度" });
      await expect(progress.getByLabel("已完成")).toHaveCount(4);
      await auditLayout(page, "guided-voice-ready");
      await page
        .getByRole("navigation", { name: "设置步骤" })
        .getByRole("button", { name: "完成" })
        .click();
      await expect(page.getByRole("dialog")).toContainText("语音键：已启用");
    });
  },
);

test("Voice setup rejects stale proposals and recovers activation without duplicate writes", async ({
  page,
}) => {
  await test.step("stale proposals are discarded without enabling an input", async () => {
    await installVoiceSetup(page);
    const setup = await readVoicePlan(page);
    await page.evaluate(() =>
      (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.fail(
        "voice.setup",
        "VOICE_SETUP_CHANGED",
      ),
    );
    await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
    await expect(setup.getByRole("alert")).toHaveText(
      "键盘或语音方案已变化，请重新读取四个模式。",
    );
    await expect(setup.getByRole("table")).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        (
          window as unknown as { voiceSetup: SetupHarness }
        ).voiceSetup.requests.some((r) => r.method === "voice.configure"),
      ),
    ).toBe(false);
  });

  await test.step("an incomplete mode cannot be enabled and explicit custom F18 stays visible", async () => {
    await clearWorkspace(page);
    await openVoiceSetup(page);
    await page.evaluate(() =>
      (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.incomplete(
        3,
      ),
    );
    const setup = await readVoicePlan(page);
    await expect(setup.getByRole("row").nth(3)).toContainText("F18");
    await expect(setup.getByRole("row").nth(3)).toContainText("自定义");
    await expect(setup.getByRole("row").nth(4)).toContainText("尚未完整读取");
    await expect(
      setup.getByRole("button", { name: "按读取方案启用语音键" }),
    ).toBeDisabled();
  });

  await test.step("reconnection during a delayed save cannot activate the replacement connection", async () => {
    await clearWorkspace(page);
    await openVoiceSetup(page);
    const setup = await readVoicePlan(page);
    await page.evaluate(() =>
      (
        window as unknown as { voiceSetup: SetupHarness }
      ).voiceSetup.holdApply(),
    );
    await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
    await expect(
      page.getByRole("button", { name: "保存录音设置" }),
    ).toBeDisabled();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as unknown as { voiceSetup: SetupHarness }
            ).voiceSetup.requests.filter((r) => r.params.action === "apply")
              .length,
        ),
      )
      .toBe(1);
    await page.evaluate(() => {
      const h = (window as unknown as { voiceSetup: SetupHarness }).voiceSetup;
      h.reconnect("setup-connection-b");
      h.releaseApply();
    });
    await expect(setup.getByRole("table")).toHaveCount(0);
    await expect(
      setup.getByRole("button", { name: "读取四模式语音方案" }),
    ).toBeEnabled();
    expect(
      await page.evaluate(() =>
        (
          window as unknown as { voiceSetup: SetupHarness }
        ).voiceSetup.requests.some((r) => r.method === "voice.configure"),
      ),
    ).toBe(false);
    await expect(
      page.getByLabel("启用 Voice 键录音", { exact: true }),
    ).not.toBeChecked();
  });

  await test.step("a connection change stops remaining mode reads and discards late read results", async () => {
    await clearWorkspace(page);
    await openVoiceSetup(page);
    await page.evaluate(() =>
      (
        window as unknown as { studioTest: Harness }
      ).studioTest.holdComponentRead(),
    );
    const setup = page.getByRole("region", { name: "首次配置语音键" });
    await setup.getByRole("button", { name: "读取四模式语音方案" }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { studioTest: Harness }).studioTest
              .componentReads.length,
        ),
      )
      .toBe(1);
    await page.evaluate(() => {
      const w = window as unknown as {
        studioTest: Harness;
        voiceSetup: SetupHarness;
      };
      w.voiceSetup.reconnect("setup-connection-b");
      w.studioTest.finishComponentRead();
    });
    await expect(
      setup.getByRole("button", { name: "读取四模式语音方案" }),
    ).toBeEnabled();
    await expect(setup.getByRole("table")).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { studioTest: Harness }).studioTest
            .componentReads.length,
      ),
    ).toBe(1);
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { voiceSetup: SetupHarness }).voiceSetup
            .requests,
      ),
    ).toEqual([]);
  });

  await test.step("saved plan and failed input activation are shown separately and can be retried", async () => {
    await clearWorkspace(page);
    await openVoiceSetup(page);
    let setup = await readVoicePlan(page);
    await page.evaluate(() =>
      (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.fail(
        "voice.setup.activate",
        "VOICE_INPUT_NOT_READY",
      ),
    );
    await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
    await expect(
      setup.getByText("模式方案已保存，输入设备尚未启用。请重新读取后重试。"),
    ).toBeVisible();
    await expect(
      page.getByLabel("启用 Voice 键录音", { exact: true }),
    ).not.toBeChecked();
    setup = await readVoicePlan(page);
    await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
    await expect(
      page.getByLabel("启用 Voice 键录音", { exact: true }),
    ).toBeChecked();
  });

  await test.step("a lost activation reply requires readback without declaring the input disabled or replaying", async () => {
    await clearWorkspace(page);
    await openVoiceSetup(page);
    const setup = await readVoicePlan(page);
    await page.evaluate(() =>
      (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.fail(
        "voice.setup.activate",
        "CONNECTION_LOST",
        true,
      ),
    );
    await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
    await expect(
      setup.getByText(
        "模式方案已保存，输入设备启用结果待确认。请重新读取后核对。",
      ),
    ).toBeVisible();
    await expect(
      page.getByLabel("启用 Voice 键录音", { exact: true }),
    ).toBeChecked();
    await expect(setup.getByRole("table")).toHaveCount(0);
    await expect(
      setup.getByRole("button", { name: "按读取方案启用语音键" }),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () =>
          (
            window as unknown as { voiceSetup: SetupHarness }
          ).voiceSetup.requests.filter((r) => r.params.action === "activate")
            .length,
      ),
    ).toBe(1);
  });
});

test("legacy global dictation preserves four modes without requesting Speech permissions", async ({
  page,
}) => {
  await installVoiceSetup(page, true);
  await page.evaluate(() =>
    (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.updateVoice({
      available: false,
      microphone: "denied",
      speech: "denied",
      accessibility: false,
    }),
  );
  const setup = await readVoicePlan(page);
  await expect(setup.getByText(/键盘当前使用全局 macOS 听写/)).toBeVisible();
  await setup.getByRole("button", { name: "系统听写设置" }).click();
  await setup.getByRole("button", { name: "Siri 设置" }).click();
  await setup.getByRole("button", { name: "按读取方案启用语音键" }).click();
  const state = await page.evaluate(() => {
    const h = (window as unknown as { voiceSetup: SetupHarness }).voiceSetup;
    return { settings: h.settings, requests: h.requests };
  });
  expect(state.settings).toEqual(["dictation", "siri"]);
  expect(state.requests.some((r) => r.method === "voice.control")).toBe(false);
  expect(
    state.requests
      .find((r) => r.params.action === "apply")!
      .params.baseline.modes.every(
        (m: any) =>
          m.legacyVoiceState === 2 &&
          m.route.settings.preset === "systemDictation",
      ),
  ).toBe(true);
});
