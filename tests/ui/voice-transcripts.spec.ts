import { clearWorkspace } from "./support/workspace";
import { capture } from "./support/visual-audit";
import { test, expect, type Page } from "@playwright/test";
import { installRuntime } from "./support/runtime-fixture";
async function setup(page: Page) {
  await installRuntime(page);
  await page.addInitScript(() => {
    const w = window as any;
    const entries: any[] = [
      {
        id: "review",
        revision: 1,
        text: "第二段新的识别结果",
        previousText: "第一段停顿前的内容",
        requiresReview: true,
      },
      {
        id: "plain",
        revision: 1,
        text: "没有输入焦点时保留的文稿",
        previousText: null,
        requiresReview: false,
      },
    ];
    const channels = new Map<string, any>();
    const enrich = (view: any) => {
      const v = structuredClone(view);
      v.inspection.methods.push("voice.transcript", "voice.control");
      v.inspection.snapshot.voice = {
        available: true,
        status: "completed",
        preferences: {
          enabled: false,
          inputDeviceId: null,
          trigger: "combined",
          locale: "zh-CN",
          autoInsert: true,
          onDeviceOnly: true,
        },
        sessionId: "review",
        text: "第二段新的识别结果",
        requiresReview: true,
        microphone: "granted",
        speech: "granted",
        accessibility: true,
        output: null,
        error: null,
        deferredTranscripts: entries.map((e) => ({
          id: e.id,
          revision: e.revision,
          preview: e.text.slice(0, 160),
          requiresReview: e.requiresReview,
        })),
      };
      return v;
    };
    const publish = () => {
      for (const { view, emit } of channels.values()) emit(enrich(view));
    };
    w.transcripts = { requests: [], fail: false, hold: false, resolve: null };
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (name: string, args: any) => {
      if (name === "runtime_watch") {
        const emit = args.channel.onmessage.bind(args.channel);
        return original(name, {
          ...args,
          channel: {
            onmessage(view: any) {
              channels.set(args.listenerId, { view, emit });
              emit(enrich(view));
            },
          },
        });
      }
      if (name === "runtime_unwatch") channels.delete(args.listenerId);
      if (name === "runtime_voice" && args.method === "voice.transcript") {
        const p = args.params;
        w.transcripts.requests.push(structuredClone(p));
        const entry = entries.find((e) => e.id === p.id);
        if (!entry) throw { code: "VOICE_TRANSCRIPT_NOT_FOUND" };
        if (p.action === "read") return structuredClone(entry);
        if (p.revision !== entry.revision)
          throw { code: "VOICE_TRANSCRIPT_CHANGED" };
        if (p.action === "edit") {
          entry.text = p.text;
          entry.revision++;
          publish();
          return structuredClone(entry);
        }
        if (entry.requiresReview && !p.confirmedReview)
          throw { code: "VOICE_REVIEW_REQUIRED" };
        if (w.transcripts.fail) throw { code: "VOICE_COPY_FAILED" };
        if (w.transcripts.hold)
          await new Promise((resolve) => {
            w.transcripts.resolve = resolve;
          });
        entries.splice(entries.indexOf(entry), 1);
        publish();
        return { copied: true };
      }
      return original(name, args);
    };
  });
  await openVoice(page);
}
async function openVoice(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^语音输入/ }).click();
  await expect(
    page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("region", { name: "保留的转写" }),
  ).toBeVisible();
}
test("Transcript review and copy keep text until the matching native acknowledgement", async ({
  page,
}) => {
  await test.step("ambiguous transcript preserves prior words and saves review before copy", async () => {
    await setup(page);
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByRole("button", { name: "复制结果", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "核对", exact: true })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByText("第一段停顿前的内容", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByLabel("核对后的文字")
      .fill("第一段和第二段都完整保留");
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "复制核对后的文字" })
      .scrollIntoViewIfNeeded();
    await capture(page, "design-voice-transcript-review");
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "复制核对后的文字" })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByText("待核对的转写", { exact: true }),
    ).toHaveCount(0);
    const requests = await page.evaluate(
      () => (window as any).transcripts.requests,
    );
    expect(requests.map((r: any) => r.action)).toEqual([
      "read",
      "edit",
      "copy",
    ]);
    expect(requests[2]).toMatchObject({ revision: 2, confirmedReview: true });
  });

  await test.step("Key1 shows retained transcripts only while viewing", async () => {
    await clearWorkspace(page);
    await openVoice(page);
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "完成", exact: true })
      .click();
    const inspector = page.getByRole("complementary", { name: "配置检查器" });
    await expect(
      inspector.getByRole("region", { name: "保留的转写" }),
    ).toBeVisible();
    await inspector.getByRole("button", { name: "修改", exact: true }).click();
    await expect(
      inspector.getByRole("region", { name: "保留的转写" }),
    ).toHaveCount(0);
  });

  await test.step("copy failure retains reviewed text for retry", async () => {
    await clearWorkspace(page);
    await openVoice(page);
    await page.evaluate(() => {
      (window as any).transcripts.fail = true;
    });
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "核对", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByLabel("核对后的文字")
      .fill("修正后的内容");
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "复制核对后的文字" })
      .click();
    await expect(
      page.getByRole("dialog", { name: "语音输入" }).getByRole("alert"),
    ).toContainText("复制失败，文稿已保留");
    await expect(
      page.getByRole("dialog", { name: "语音输入" }).getByLabel("核对后的文字"),
    ).toHaveValue("修正后的内容");
    await page.evaluate(() => {
      (window as any).transcripts.fail = false;
    });
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "复制核对后的文字" })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByText("待核对的转写", { exact: true }),
    ).toHaveCount(0);
  });

  await test.step("unconfirmed copy retains the entry until native acknowledgement", async () => {
    await clearWorkspace(page);
    await openVoice(page);
    await page.evaluate(() => {
      (window as any).transcripts.hold = true;
    });
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "展开", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "语音输入" })
      .getByRole("button", { name: "复制文稿" })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByText("待复制的转写", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByRole("button", { name: "处理中…" }),
    ).toBeDisabled();
    await page.evaluate(() => (window as any).transcripts.resolve());
    await expect(
      page
        .getByRole("dialog", { name: "语音输入" })
        .getByText("待复制的转写", { exact: true }),
    ).toHaveCount(0);
  });
});
