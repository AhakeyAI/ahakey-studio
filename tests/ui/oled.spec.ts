import { clearWorkspace } from "./support/workspace";
import { test, expect, type Page } from "@playwright/test";
import { installWindowLifecycle } from "./support/window-fixture";
import { auditLayout } from "./support/visual-audit";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any,
      states = ["working", "waiting", "done"];
    const targets = [0, 1, 2, 3]
      .flatMap((mode) => [
        { kind: "modeDefault", mode },
        ...states.map((state) => ({ kind: "modeState", mode, state })),
      ])
      .concat(states.map((state) => ({ kind: "multiState", state })) as any);
    const saved = sessionStorage.getItem("oled-runtime-fixture");
    const state: any = saved
      ? JSON.parse(saved)
      : {
          requests: [],
          controls: [],
          operations: [],
          resources: {},
          derived: [],
          entries: targets.map((target) => ({
            target,
            valid: false,
            writeState: "empty",
            frameCount: 0,
            byteLength: 0,
            crc32: 0,
            maxFrames: target.kind === "modeDefault" ? 8 : 12,
          })),
        };
    const view: any = {
      status: "connected",
      generation: 1,
      error: null,
      configurationEpochs: {},
      inspection: {
        instanceId: "test-runtime",
        runtimeVersion: "0.1.0",
        protocol: { major: 1, minor: 0 },
        methods: [
          "oled.edit",
          "resource.preview",
          "resource.limitFrames",
          "oled.get",
          "configuration.get",
          "operation.get",
        ],
        snapshot: {
          instanceId: "test-runtime",
          sequence: "0",
          devices: [
            {
              deviceId: "mock-x1",
              name: "AhaKey X1",
              connectionState: "ready",
              workMode: 0,
              batteryPercent: 80,
              lever: "up",
            },
          ],
          operations: state.operations,
        },
      },
    };
    const listeners = new Map<string, any>();
    function publish() {
      sessionStorage.setItem("oled-runtime-fixture", JSON.stringify(state));
      for (const c of listeners.values()) c.onmessage(structuredClone(view));
    }
    const same = (a: any, b: any) =>
      a.kind === b.kind && a.mode === b.mode && a.state === b.state;
    w.oledTest = state;
    w.oledView = view;
    w.preparedImages = [];
    w.oledPublish = publish;
    w.oledFinish = (count: number, status = "completed", receipts = true) => {
      const req = state.requests.at(-1),
        op = state.operations.find(
          (o: any) => o.operationId === req.operationId,
        );
      const confirmed = req.items.slice(0, count).map((item: any) => {
        const resource = state.resources[item.resourceId],
          entry = state.entries.find((e: any) => same(e.target, item.target));
        Object.assign(entry, {
          valid: true,
          writeState: "valid",
          frameCount: resource.frameCount,
          byteLength: resource.byteLength,
          crc32: resource.crc32,
        });
        return {
          resourceId: item.resourceId,
          baseline: {
            profile: "x1-cp2-resource-v1",
            entry: structuredClone(entry),
          },
        };
      });
      Object.assign(op, {
        status,
        progress: count / req.items.length,
        effect: status === "completed" ? "complete" : "partial",
        oledReceipts: receipts ? confirmed : [],
        errorCode: status === "paused" ? "DEVICE_TIMEOUT" : null,
      });
      view.configurationEpochs["mock-x1"] = String(
        Number(view.configurationEpochs["mock-x1"] ?? 0) + 1,
      );
      publish();
    };
    let callback = 0;
    w.isTauri = true;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      transformCallback: () => ++callback,
      unregisterCallback: () => {},
      invoke: async (command: string, args: any) => {
        if (command === "island_control")
          return { enabled: args.enabled ?? true, route: null };
        if (command.startsWith("plugin:event|")) return 0;
        if (command === "runtime_service_status")
          return {
            phase: "external",
            restarts: 0,
            childPid: null,
            updatedAtMs: 0,
            message: "已连接独立 Runtime。",
          };
        if (command === "runtime_watch") {
          listeners.set(args.listenerId, args.channel);
          publish();
          return;
        }
        if (command === "runtime_unwatch") {
          listeners.delete(args.listenerId);
          return;
        }
        if (command === "runtime_prepare_resource") {
          w.preparedImages.push(args.bytes);
          const n = Object.keys(state.resources).length + 1,
            frameCount = w.sourceFrames ?? 1;
          const r = {
            resourceId: n.toString(16).padStart(64, "0"),
            width: 160,
            height: 80,
            frameCount,
            intervalMs: 100,
            byteLength: 28672 * frameCount,
            crc32: n,
          };
          state.resources[r.resourceId] = r;
          return structuredClone(r);
        }
        if (command === "runtime_preview_resource") {
          return {
            resourceId: args.resourceId,
            rgb565: "f800".repeat(
              160 * 80 * state.resources[args.resourceId].frameCount,
            ),
          };
        }
        if (command === "runtime_limit_resource") {
          state.derived.push(args);
          const original = state.resources[args.resourceId];
          if (!original) throw new Error("missing resource");
          if (original.frameCount <= args.maxFrames)
            return structuredClone(original);
          const r = {
            ...original,
            resourceId: "f".repeat(64),
            frameCount: args.maxFrames,
            byteLength: 28672 * args.maxFrames,
            crc32: 99,
          };
          state.resources[r.resourceId] = r;
          return r;
        }
        if (command === "runtime_oled") {
          const result = {
            profile: "x1-cp2-resource-v1",
            width: 160,
            height: 80,
            intervalMs: 100,
            entries: structuredClone(state.entries),
          };
          if (w.deferOled)
            return new Promise((resolve) => {
              w.resolveOled = () => resolve(result);
            });
          return result;
        }
        if (command === "runtime_configuration")
          return {
            deviceId: "mock-x1",
            baseToken: "base-a",
            configuration: null,
          };
        if (command === "runtime_operation")
          return structuredClone(
            state.operations.find(
              (o: any) => o.operationId === args.operationId,
            ),
          );
        if (command === "runtime_edit_oled") {
          state.requests.push(structuredClone(args.request));
          state.operations.push({
            operationId: args.request.operationId,
            deviceId: "mock-x1",
            status: "running",
            progress: 0.4,
            effect: "unknown",
            errorCode: null,
          });
          publish();
          return { operationId: args.request.operationId, status: "accepted" };
        }
        if (command === "runtime_control_operation") {
          state.controls.push({ id: args.operationId, resume: args.resume });
          const op = state.operations.find(
            (o: any) => o.operationId === args.operationId,
          );
          op.status = args.resume ? "running" : "paused";
          publish();
          return structuredClone(op);
        }
        throw new Error(`Unexpected command ${command}`);
      },
    };
  });
  await installWindowLifecycle(page);
});
async function open(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "LCD 屏幕", exact: true }).click();
  await page.getByRole("button", { name: "修改", exact: true }).click();
}
async function file(page: Page, name = "oled.png") {
  await page.getByLabel("选择画面文件").setInputFiles({
    name,
    mimeType: "image/png",
    buffer: await import("node:fs/promises").then((fs) =>
      fs.readFile("tests/fixtures/oled.png"),
    ),
  });
  await expect(
    page.getByText(new RegExp(`${name.replaceAll(".", "\\.")} ·`)),
  ).toBeVisible();
}
async function write(page: Page) {
  await page.getByRole("button", { name: "写入键盘", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "写入屏幕画面" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "确认写入", exact: true }).click();
}
test(
  "OLED artwork stays local until its scoped proposal and receipt are verified",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("three states keep independent drafts, derive default artwork and verify each receipt", async () => {
      await open(page);
      await file(page, "working.png");
      await page
        .getByRole("button", { name: "等待处理画面", exact: true })
        .click();
      await file(page, "waiting.png");
      await page
        .getByRole("button", { name: "已完成画面", exact: true })
        .click();
      await page.evaluate(() => {
        (window as any).sourceFrames = 12;
      });
      await file(page, "done.png");
      await expect(
        page.getByRole("button", { name: "写入键盘", exact: true }),
      ).toBeInViewport({ ratio: 1 });
      await auditLayout(page, "screen-three-states");
      await write(page);
      const req = await page.evaluate(
        () => (window as any).oledTest.requests[0],
      );
      expect(req.items.map((i: any) => i.target)).toEqual([
        { kind: "modeDefault", mode: 0 },
        { kind: "modeState", mode: 0, state: "working" },
        { kind: "modeState", mode: 0, state: "waiting" },
        { kind: "modeState", mode: 0, state: "done" },
      ]);
      expect(req.items[0].resourceId).not.toBe(req.items[3].resourceId);
      await page.evaluate(() => (window as any).oledFinish(4));
      await expect(
        page.getByRole("dialog", { name: "画面已写入" }),
      ).toContainText("已确认 4 / 4");
      await page.getByRole("button", { name: "完成编辑", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "修改", exact: true }),
      ).toBeVisible();
      await expect(page.getByText(/个画面槽位待写入/)).toHaveCount(0);
      await expect(
        page.getByRole("img", { name: "已完成已确认画面" }),
      ).toBeVisible();
    });

    await test.step("pause and reload resume the original multi-task proposal", async () => {
      await clearWorkspace(page);
      await open(page);
      await page.getByRole("button", { name: "多任务", exact: true }).click();
      await page
        .getByRole("button", { name: "已完成画面", exact: true })
        .click();
      await file(page);
      await write(page);
      await expect(
        page.getByRole("progressbar", { name: "上传进度" }),
      ).toHaveAttribute("value", "40");
      await page.getByRole("button", { name: "暂停写入并恢复键盘" }).click();
      await expect(
        page.getByRole("dialog", { name: "上传已暂停" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "返回编辑", exact: true }).click();
      await page.reload();
      await page.getByRole("button", { name: /^任务记录/ }).click();
      await page.getByRole("button", { name: "继续上传", exact: true }).click();
      const state = await page.evaluate(() => (window as any).oledTest);
      expect(state.requests).toHaveLength(1);
      expect(state.requests[0].items[0].target).toEqual({
        kind: "multiState",
        state: "done",
      });
      expect(state.controls.map((c: any) => c.resume)).toEqual([false, true]);
    });

    await test.step("mode changes leave drafts isolated and only the selected mode is submitted", async () => {
      await clearWorkspace(page);
      await open(page);
      await file(page, "claude.png");
      await page.getByRole("tab", { name: "Codex", exact: true }).click();
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(page.getByText(/claude.png/)).toHaveCount(0);
      await file(page, "codex.png");
      await write(page);
      const req = await page.evaluate(
        () => (window as any).oledTest.requests[0],
      );
      expect(req.items).toHaveLength(1);
      expect(req.items[0].target.mode).toBe(2);
      const workspace = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!),
      );
      expect(workspace.screenDrafts["mock-x1"].slots["1"].dirty).toBe(true);
    });

    await test.step("partial receipts survive reopening and completion without receipts preserves remaining drafts", async () => {
      await clearWorkspace(page);
      await open(page);
      await file(page, "one.png");
      await page
        .getByRole("button", { name: "等待处理画面", exact: true })
        .click();
      await file(page, "two.png");
      await write(page);
      await page.evaluate(() => (window as any).oledFinish(1, "paused"));
      await expect(page.getByRole("dialog")).toContainText("已确认 1 / 2");
      let workspace = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!),
      );
      expect(workspace.screenDrafts["mock-x1"].slots["1"].dirty).toBe(false);
      expect(workspace.screenDrafts["mock-x1"].slots["2"].dirty).toBe(true);
      await page.getByRole("button", { name: "继续上传", exact: true }).click();
      await page.evaluate(() =>
        (window as any).oledFinish(2, "completed", false),
      );
      await expect(page.getByRole("dialog")).toContainText(
        "画面确认回执仍待核对",
      );
      await expect(
        page.getByRole("button", { name: "完成编辑", exact: true }),
      ).toHaveCount(0);
      workspace = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!),
      );
      expect(workspace.screenDrafts["mock-x1"].slots["2"].dirty).toBe(true);
    });

    await test.step("static crop remains local and survives hiding the window", async () => {
      await clearWorkspace(page);
      await open(page);
      const png = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 320;
        c.height = 240;
        const x = c.getContext("2d")!;
        x.fillStyle = "#233c30";
        x.fillRect(0, 0, 320, 240);
        return c.toDataURL().split(",")[1];
      });
      const input = {
        name: "portrait.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      };
      await page.getByLabel("选择画面文件").setInputFiles(input);
      await page.getByRole("button", { name: "取消", exact: true }).click();
      expect(
        await page.evaluate(() => (window as any).preparedImages.length),
      ).toBe(0);
      await page.getByLabel("选择画面文件").setInputFiles(input);
      await page.getByRole("slider", { name: "缩放", exact: true }).fill("2");
      await page.evaluate(() => (window as any).windowTest.close());
      expect(
        await page.evaluate(() => (window as any).windowTest.calls),
      ).toEqual(["plugin:window|hide"]);
      await page
        .getByRole("button", { name: "使用此画面", exact: true })
        .click();
      await expect(page.getByText(/portrait-160x80.png ·/)).toBeVisible();
      const result = await page.evaluate(() => {
        const w = window as any;
        const data = new DataView(Uint8Array.from(w.preparedImages[0]).buffer);
        return {
          width: data.getUint32(16),
          height: data.getUint32(20),
          writes: w.oledTest.requests.length,
        };
      });
      expect(result).toEqual({ width: 160, height: 80, writes: 0 });
    });

    await test.step("old device-only artwork remains unassigned until a state is explicitly chosen", async () => {
      await clearWorkspace(page);
      await open(page);
      await file(page, "legacy.png");
      await page.evaluate(() => {
        const w = window as any,
          workspace = JSON.parse(
            localStorage.getItem("ahakey.studio.keymap.v1")!,
          );
        const old = workspace.screenDrafts["mock-x1"].slots["1"];
        workspace.oledDrafts = {
          "mock-x1": { filename: old.filename, resource: old.resource },
        };
        delete workspace.screenDrafts;
        delete workspace.screenTasks;
        localStorage.setItem(
          "ahakey.studio.keymap.v1",
          JSON.stringify(workspace),
        );
        w.oledPublish();
      });
      await page.reload();
      await page.getByRole("button", { name: "LCD 屏幕", exact: true }).click();
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(page.getByText(/尚未指定画面/)).toBeVisible();
      await expect(page.getByText(/个画面槽位待写入/)).toHaveCount(0);
      await page
        .getByRole("button", { name: "等待处理画面", exact: true })
        .click();
      await page
        .getByRole("button", { name: "用于当前状态", exact: true })
        .click();
      await expect(page.getByText(/1 个画面槽位待写入/)).toBeVisible();
      await write(page);
      const req = await page.evaluate(
        () => (window as any).oledTest.requests[0],
      );
      expect(req.items).toHaveLength(1);
      expect(req.items[0].target).toEqual({
        kind: "modeState",
        mode: 0,
        state: "waiting",
      });
    });

    await test.step("RGB565 playback uses prepared frames and clearing stays local", async () => {
      await clearWorkspace(page);
      await open(page);
      await page.evaluate(() => {
        (window as any).sourceFrames = 3;
      });
      await file(page);
      await page.getByRole("button", { name: "预览画面", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "预览屏幕画面" });
      await expect(dialog).toContainText("/ 3 帧");
      const pixel = await dialog
        .locator("canvas")
        .evaluate((c) =>
          Array.from(
            (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
              .data,
          ),
        );
      expect(pixel).toEqual([255, 0, 0, 255]);
      await dialog.getByRole("button", { name: "完成" }).click();
      await page.getByRole("button", { name: "清空本地素材" }).click();
      await expect(page.getByText(/个画面槽位待写入/)).toHaveCount(0);
      expect(
        await page.evaluate(() => (window as any).oledTest.requests),
      ).toEqual([]);
    });
  },
);

test("OLED writes invalidate stale metadata, reviews and confirmations", async ({
  page,
}) => {
  await test.step("external artwork changes require review and another change invalidates reviewed overwrite", async () => {
    await open(page);
    await file(page);
    await page.evaluate(() => {
      (window as any).oledTest.entries[1].writeState = "invalid";
    });
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "键盘画面已变化" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => (window as any).oledTest.requests.length),
    ).toBe(0);
    await page.evaluate(() => {
      (window as any).oledTest.entries[1].writeState = "empty";
    });
    await page.getByRole("button", { name: "确认覆盖这次读回值" }).click();
    await expect(
      page.getByRole("dialog", { name: "键盘画面已变化" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "采用这次键盘画面" }).click();
    await expect(page.getByText(/个画面槽位待写入/)).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as any).oledTest.requests.length),
    ).toBe(0);
  });

  await test.step("a late metadata read from the old Runtime cannot replace the new connection", async () => {
    await clearWorkspace(page);
    await open(page);
    await file(page);
    await page.evaluate(() => {
      (window as any).deferOled = true;
    });
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => typeof (window as any).resolveOled))
      .toBe("function");
    await page.evaluate(() => {
      const w = window as any;
      w.oldOled = w.resolveOled;
      w.deferOled = false;
      Object.assign(w.oledTest.entries[1], {
        valid: true,
        writeState: "valid",
        frameCount: 6,
        byteLength: 6 * 28672,
        crc32: 99,
      });
      w.oledView.generation++;
      w.oledPublish();
    });
    await expect(
      page.getByRole("button", { name: "进行中画面", exact: true }),
    ).toContainText("6 帧");
    await page.evaluate(() => (window as any).oldOled());
    await expect(
      page.getByRole("button", { name: "进行中画面", exact: true }),
    ).toContainText("6 帧");
    await expect(
      page.getByRole("button", { name: "修改", exact: true }),
    ).toBeVisible();
    const workspace = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!),
    );
    expect(
      workspace.screenDrafts["mock-x1"].slots["1"].baseline.entry.valid,
    ).toBe(false);
    expect(workspace.screenDrafts["mock-x1"].slots["1"].dirty).toBe(true);
  });

  await test.step("reconnection invalidates a displayed write confirmation", async () => {
    await clearWorkspace(page);
    await open(page);
    await file(page);
    await page.getByRole("button", { name: "写入键盘", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "写入屏幕画面" }),
    ).toBeVisible();
    await page.evaluate(() => {
      const w = window as any;
      w.oledView.generation++;
      w.oledPublish();
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as any).oledTest.requests.length),
    ).toBe(0);
    await expect(page.getByText(/1 个画面槽位待写入/)).toBeVisible();
  });
});
