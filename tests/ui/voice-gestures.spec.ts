import { clearWorkspace } from "./support/workspace";
import { test, expect, type Page } from "@playwright/test";
import type { ClientView, VoiceView } from "../../src/runtime/types";
import { installRuntime } from "./support/runtime-fixture";
import { auditLayout } from "./support/visual-audit";

type VoiceHarness = {
  requests: unknown[];
  update(patch: Partial<VoiceView>): void;
};
async function setup(page: Page, legacy = false) {
  await installRuntime(page);
  await page.addInitScript(
    ({ legacy }) => {
      const w = window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (name: string, args: any) => Promise<any>;
        };
        voiceTest: VoiceHarness;
      };
      let voice: VoiceView = {
        available: true,
        status: "idle",
        preferences: {
          enabled: false,
          inputDeviceId: "hid-a",
          trigger: legacy ? "hold" : "combined",
          locale: "zh-CN",
          autoInsert: false,
          onDeviceOnly: false,
          ...(legacy ? {} : { deviceId: "mock-x1", longPressThresholdMs: 500 }),
        },
        sessionId: null,
        text: "",
        error: null,
        microphone: "granted",
        speech: "granted",
        accessibility: true,
        output: null,
        ...(legacy
          ? {}
          : {
              supportedTriggers: ["combined", "hold", "toggle"] as const,
              routeReady: true,
              pressPending: false,
              routeContext: {
                deviceId: "mock-x1",
                connectionId: "connection-a",
                mode: 0,
              },
            }),
      } as VoiceView;
      const channels = new Map<
        string,
        { view: ClientView; emit: (view: ClientView) => void }
      >();
      const enrich = (view: ClientView) => {
        const value = structuredClone(view);
        value.inspection!.methods.push(
          "voice.get",
          "voice.configure",
          "voice.control",
        );
        value.inspection!.snapshot.voice = structuredClone(voice);
        value.inspection!.snapshot.input = {
          status: "listening",
          permission: "granted",
          devices: [
            { inputDeviceId: "hid-a", name: "AhaKey", stableId: "physical-a" },
            { inputDeviceId: "hid-b", name: "AhaKey", stableId: "physical-b" },
          ],
        };
        return value;
      };
      w.voiceTest = {
        requests: [],
        update(patch) {
          voice = { ...voice, ...patch };
          for (const { view, emit } of channels.values()) emit(enrich(view));
        },
      };
      const invoke = w.__TAURI_INTERNALS__.invoke;
      w.__TAURI_INTERNALS__.invoke = async (name, args) => {
        if (name === "runtime_watch") {
          const emit = args.channel.onmessage.bind(args.channel);
          return invoke(name, {
            ...args,
            channel: {
              onmessage(view: ClientView) {
                channels.set(args.listenerId, { view, emit });
                emit(enrich(view));
              },
            },
          });
        }
        if (name === "runtime_unwatch") channels.delete(args.listenerId);
        if (name === "runtime_voice") {
          w.voiceTest.requests.push(structuredClone(args));
          if (args.method === "voice.configure")
            w.voiceTest.update({ preferences: args.params });
          return structuredClone(voice);
        }
        return invoke(name, args);
      };
    },
    { legacy },
  );
  await openVoice(page);
}
async function openVoice(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^语音输入/ }).click();
  await expect(page.getByLabel("录音方式")).toBeVisible();
}
test("Gesture settings validate threshold, input ownership and recording state", async ({
  page,
}) => {
  await test.step("native combined gestures save a threshold and exact keyboard/input identities", async () => {
    await setup(page);
    await expect(page.getByLabel("录音方式")).toHaveValue("combined");
    await page.getByLabel("长按判定时间（毫秒）").fill("650");
    await page.getByLabel("输入设备", { exact: true }).selectOption("hid-b");
    await page.getByRole("button", { name: "保存录音设置" }).click();
    const requests = await page.evaluate(
      () =>
        (window as unknown as { voiceTest: VoiceHarness }).voiceTest.requests,
    );
    expect(requests).toMatchObject([
      {
        method: "voice.configure",
        params: {
          trigger: "combined",
          longPressThresholdMs: 650,
          inputDeviceId: "hid-b",
          deviceId: "mock-x1",
        },
      },
    ]);
    await page.getByLabel("录音方式").scrollIntoViewIfNeeded();
    await auditLayout(page, "voice-combined-gestures");
  });

  await test.step("pending gestures lock settings while a finishing session allows the next recording", async () => {
    await clearWorkspace(page);
    await openVoice(page);
    await page.evaluate(() =>
      (window as unknown as { voiceTest: VoiceHarness }).voiceTest.update({
        pressPending: true,
      }),
    );
    await expect(
      page.getByText("语音键已按下，正在判断短按或长按…"),
    ).toBeVisible();
    await expect(page.locator(".voice-status strong")).toHaveText(
      "语音键已按下",
    );
    await expect(page.getByLabel("录音方式")).toBeDisabled();
    await expect(page.getByRole("button", { name: "开始试录" })).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "保存录音设置" }),
    ).toBeDisabled();
    await page.evaluate(() =>
      (window as unknown as { voiceTest: VoiceHarness }).voiceTest.update({
        pressPending: false,
        gesture: "longPress",
        status: "recording",
        sessionId: "voice-a",
        capturePhase: "starting",
      }),
    );
    await expect(page.locator(".voice-status strong")).toHaveText(
      "正在启动麦克风",
    );
    await expect(
      page.getByText("长按录音，松开结束", { exact: true }),
    ).toHaveCount(0);
    await page.evaluate(() =>
      (window as unknown as { voiceTest: VoiceHarness }).voiceTest.update({
        capturePhase: "recording",
      }),
    );
    await expect(
      page.getByText("长按录音，松开结束", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("长按判定时间（毫秒）")).toBeDisabled();
    await page.evaluate(() =>
      (window as unknown as { voiceTest: VoiceHarness }).voiceTest.update({
        status: "finalizing",
      }),
    );
    await expect(page.locator(".voice-status strong")).toHaveText(
      "正在完成转写",
    );
    await expect(
      page.getByText("长按录音，松开结束", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel("录音方式")).toBeDisabled();
    await expect(page.getByRole("button", { name: "开始试录" })).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "结束录音", exact: true }),
    ).toBeDisabled();
    await page.evaluate(() =>
      (window as unknown as { voiceTest: VoiceHarness }).voiceTest.update({
        status: "idle",
        microphone: "denied",
        gesture: null,
        sessionId: null,
        capturePhase: null,
      }),
    );
    await expect(page.getByRole("button", { name: "开始试录" })).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "请求麦克风与语音权限" }),
    ).toBeEnabled();
  });

  await test.step("invalid thresholds cannot be saved and a missing bound keyboard stays explicit", async () => {
    await clearWorkspace(page);
    await openVoice(page);
    await page.getByLabel("长按判定时间（毫秒）").fill("199");
    await expect(
      page.getByRole("button", { name: "保存录音设置" }),
    ).toBeDisabled();
    await page.getByLabel("长按判定时间（毫秒）").fill("2000");
    await expect(
      page.getByRole("button", { name: "保存录音设置" }),
    ).toBeEnabled();
    await page.evaluate(() =>
      (window as unknown as { voiceTest: VoiceHarness }).voiceTest.update({
        routeReady: false,
        preferences: {
          enabled: true,
          inputDeviceId: "hid-a",
          deviceId: "mock-x1",
          trigger: "combined",
          longPressThresholdMs: 500,
          locale: "zh-CN",
          autoInsert: false,
          onDeviceOnly: false,
        },
      }),
    );
    await expect(
      page.getByText("等待关联键盘连接并读取当前模式，Voice 键暂未就绪。"),
    ).toBeVisible();
    await expect(page.getByLabel("语音关联键盘")).toHaveValue("mock-x1");
  });
});

test("older Runtime retains hold and toggle without advertising unsupported settings", async ({
  page,
}) => {
  await setup(page, true);
  await expect(page.getByLabel("录音方式")).toHaveValue("hold");
  await expect(page.getByLabel("语音关联键盘")).toHaveCount(0);
  await expect(page.getByLabel("长按判定时间（毫秒）")).toHaveCount(0);
  await expect(
    page.getByRole("option", { name: "短按切换，长按松开结束" }),
  ).toHaveCount(0);
  await page.getByLabel("录音方式").selectOption("toggle");
  await page.getByRole("button", { name: "保存录音设置" }).click();
  const requests = (await page.evaluate(
    () => (window as unknown as { voiceTest: VoiceHarness }).voiceTest.requests,
  )) as { params: Record<string, unknown> }[];
  expect(requests[0].params.trigger).toBe("toggle");
  expect(requests[0].params).not.toHaveProperty("longPressThresholdMs");
  expect(requests[0].params).not.toHaveProperty("deviceId");
});
