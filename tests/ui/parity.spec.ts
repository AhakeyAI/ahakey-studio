import { clearWorkspace } from "./support/workspace";
import { expect, test, type Page } from "@playwright/test";
import { installRuntime } from "./support/runtime-fixture";
import { auditLayout } from "./support/visual-audit";

const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
async function more(page: Page, name: string) {
  await page.getByLabel("更多菜单", { exact: true }).click();
  await page.locator(".menu-popover button").filter({ hasText: name }).click();
}
async function openHooks(page: Page, state = {}, methods: string[] = []) {
  await page.evaluate(
    ({ state, methods }) =>
      (window as any).studioTest.publishCapabilities(methods, {
        hooks: {
          preferences: {
            enabled: true,
            inputDeviceId: "hid-1",
            deviceId: "mock-x1",
            approveUsage: 9,
            rejectUsage: 41,
            allowAutomatic: false,
          },
          learning: null,
          sessions: [],
          approvals: [],
          ...state,
        },
      }),
    { state, methods },
  );
  await more(page, "AI 联动与审批");
}
const commands = (page: Page) => page.evaluate(() => (window as any).received);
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
  await page.evaluate(() => {
    const w = window as any;
    const s = w.studioTest;
    const t = w.__TAURI_INTERNALS__;
    w.received = [];
    const previous = t.invoke;
    t.invoke = async (cmd: string, args: any) => {
      if (cmd === "runtime_device_control") {
        const c = args.request.control;
        w.received.push(c);
        if (c.action === "readLights") return { effects: Array(9).fill(0) };
        if (c.action === "readStandby") return { minutes: 30 };
        if (c.action === "readRestore")
          return { restore: { state: "never", attempt: 0, handled: true } };
        if (c.action === "restore" || c.action === "verifyRestore")
          return {
            restore: { state: "complete", attempt: 1, handled: true },
            defaultsMatch: c.action === "verifyRestore" ? true : undefined,
          };
        return c;
      }
      if (cmd === "runtime_hooks") {
        w.received.push({ method: args.method, ...args.params });
        return {};
      }
      if (cmd === "runtime_operation" && w.lost) {
        w.received.push({ query: args.operationId });
        return w.lost;
      }
      if (
        cmd === "system_open_settings" &&
        args.pane === "terminalAccessibility"
      ) {
        w.received.push({ cmd, pane: args.pane });
        return;
      }
      if (cmd === "terminal_control") {
        if (args.action !== "get")
          w.received.push({ cmd, action: args.action });
        if (args.action === "enable") w.terminal = "accessibility";
        if (args.action === "disable") w.terminal = "disabled";
        return {
          status: w.terminal ?? "disabled",
          canAuthorize: w.terminal === "accessibility",
        };
      }
      if (cmd === "check_release") return "0.2.2";
      if (cmd === "download_release" || cmd === "open_release") {
        w.received.push({
          cmd,
          requested: args.requested,
          reveal: args.reveal,
        });
        if (w.rejectUpdate) throw new Error("digest");
        return "AhaKey-Studio-v0.2.2-macos-aarch64.dmg";
      }
      if (cmd === "runtime_voice" && args.method === "voice.handoff") {
        w.received.push(args.params);
        const keys = [0, 1, 2, 3].map((mode) => ({
          mode,
          action: { type: "shortcut", keyCode: 4, modifiers: [] },
        }));
        const baseline = { keys, voiceState: 0 };
        if (args.params.action === "prepare")
          return { deviceId: "mock-x1", connectionId: "session-A", baseline };
        const receipt = {
          deviceId: "mock-x1",
          operationId:
            args.params.request?.operationId ?? args.params.operationId,
          status: "completed",
          voiceHandoff: {
            before: baseline,
            choice: "local",
            verifiedConnectionId: "session-A",
            hostPrepared: true,
          },
        };
        if (w.loseReply && args.params.action === "apply") {
          w.lost = receipt;
          throw { code: "UNREACHABLE", message: "lost", outcomeUnknown: true };
        }
        return receipt;
      }
      return previous(cmd, args);
    };
    s.updateDevice({
      information: {
        connectionId: "session-A",
        firmware: { status: "reported", version: "1.4.6" },
        capabilities: {
          fields: {},
          configurationReadback: "supported",
          k1Routes: "supported",
        },
      },
    });
    s.publishCapabilities(
      ["device.control", "voice.handoff", "voice.control", "hooks.get"],
      {
        input: {
          status: "listening",
          permission: "granted",
          devices: [{ inputDeviceId: "hid-1", name: "AhaKey X1" }],
        },
      },
    );
  });
}

test(
  "Device changes, recorded shortcuts and factory restore require explicit confirmation",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("device settings only write on confirmation and carry the snapshot", async () => {
      await press(page, "模式与待机");
      await press(page, "读取待机时间");
      await page.getByLabel("自动待机").selectOption("60");
      await press(page, "保存待机时间");
      await expect
        .poll(() => commands(page))
        .toEqual([{ action: "readStandby" }]);
      await press(page, "确认写入");
      await expect
        .poll(() => commands(page))
        .toContainEqual({ action: "standby", baseline: 30, minutes: 60 });
      await press(page, "灯条与亮度");
      await press(page, "读取并编辑灯效");
      await page
        .getByRole("combobox", { name: "工作状态", exact: true })
        .selectOption("1");
      await page
        .getByRole("combobox", { name: "灯光效果", exact: true })
        .selectOption("16");
      await press(page, "在键盘预览");
      await press(page, "停止预览");
      await auditLayout(page, "light-states");
      await press(page, "保存灯效");
      await press(page, "确认写入");
      await expect
        .poll(() => commands(page))
        .toContainEqual({
          action: "light",
          mode: 0,
          state: 1,
          effect: 16,
          baseline: 0,
        });
    });

    await test.step("restore needs USB, confirmation and an independent verification", async () => {
      await openWorkspace(page);
      await more(page, "恢复出厂设置");
      await press(page, "读取恢复状态");
      await expect(
        page.getByRole("button", { name: "恢复默认配置" }),
      ).toBeDisabled();
      await page.getByRole("checkbox", { name: /已连接 USB/ }).check();
      await press(page, "恢复默认配置");
      await expect
        .poll(() => commands(page))
        .toEqual([{ action: "readRestore" }]);
      await press(page, "确认恢复");
      await press(page, "只读核对默认值");
      await expect(page.getByRole("dialog")).toContainText("默认值已核对");
      expect((await commands(page)).map((x: any) => x.action)).toEqual([
        "readRestore",
        "restore",
        "verifyRestore",
      ]);
    });

    await test.step("recorded shortcut stays a draft and never writes without review", async () => {
      await openWorkspace(page);
      await press(page, "修改");
      await press(page, "录入快捷键");
      await page.keyboard.press("Shift+Control+KeyP");
      await expect(
        page.getByRole("combobox", { name: "按键", exact: true }),
      ).toHaveValue("19");
      await expect(page.getByLabel("Ctrl", { exact: true })).toBeChecked();
      await expect(page.getByLabel("Shift", { exact: true })).toBeChecked();
      expect(
        await page.evaluate(() => (window as any).studioTest.requests),
      ).toEqual([]);
    });
  },
);

test(
  "Update installation requires verification and an explicit open",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("downloading and opening a verified update take separate explicit actions", async () => {
      await more(page, "固件升级");
      await expect(page.getByRole("dialog")).toContainText("1.4.6");
      await page.keyboard.press("Escape");
      await more(page, "关于 AhaKey");
      await press(page, "检查更新");
      await expect(page.getByRole("dialog")).toContainText("0.2.2");
      expect(await commands(page)).toEqual([]);
      await press(page, "下载并校验");
      await expect(page.getByText(/已验证并保存/)).toBeVisible();
      expect(await commands(page)).toEqual([
        { cmd: "download_release", requested: "0.2.2" },
      ]);
      await press(page, "在访达中显示");
      await press(page, "打开安装包");
      expect((await commands(page)).slice(1)).toEqual(
        [true, false].map((reveal) => ({
          cmd: "open_release",
          requested: "0.2.2",
          reveal,
        })),
      );
    });

    await test.step("unverified downloads cannot be opened", async () => {
      await openWorkspace(page);
      await page.evaluate(() => ((window as any).rejectUpdate = true));
      await more(page, "关于 AhaKey");
      await press(page, "检查更新");
      await press(page, "下载并校验");
      await expect(page.getByText(/下载或校验失败/)).toBeVisible();
      await expect(page.getByText("打开安装包")).toHaveCount(0);
    });
  },
);

test(
  "Voice handoff applies a reviewed snapshot once and recovers lost receipts",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("handoff only applies reviewed four-mode snapshot and reuses the receipt", async () => {
      await page.evaluate(() =>
        (window as any).studioTest.updateVoice({
          routes: {},
          routeReady: true,
        }),
      );
      await more(page, "语音输入");
      await page
        .locator("summary")
        .filter({ hasText: "四模式 Voice 接管" })
        .click();
      await press(page, "检查四模式绑定");
      await expect(page.getByText("→ F18", { exact: true })).toHaveCount(4);
      await auditLayout(page, "handoff");
      await press(page, "核对接管方案");
      expect(await commands(page)).toHaveLength(1);
      await press(page, "确认接管");
      await press(page, "只读复核上次接管");
      const [, apply, verify] = await commands(page);
      expect(apply.request).toMatchObject({
        choice: "local",
        confirmed: true,
        connectionId: "session-A",
        inputDeviceId: "hid-1",
      });
      expect(verify).toMatchObject({
        action: "verify",
        operationId: apply.request.operationId,
      });
    });

    await test.step("lost handoff response is recovered by ID after closing, with no second apply", async () => {
      await openWorkspace(page);
      await page.evaluate(() => {
        const w = window as any;
        w.loseReply = true;
        w.studioTest.updateVoice({ routes: {}, routeReady: true });
      });
      const expand = () =>
        page
          .locator("summary")
          .filter({ hasText: "四模式 Voice 接管" })
          .click();
      await more(page, "语音输入");
      await expand();
      await press(page, "检查四模式绑定");
      await press(page, "核对接管方案");
      await press(page, "确认接管");
      await expect(page.getByText("查询上次接管记录")).toBeVisible();
      await page.keyboard.press("Escape");
      await more(page, "语音输入");
      await expand();
      await expect(
        page.getByRole("button", { name: "检查四模式绑定" }),
      ).toBeDisabled();
      await press(page, "查询上次接管记录");
      await press(page, "只读复核上次接管");
      const requests = await commands(page);
      expect(requests.map((r: any) => r.action ?? "lookup")).toEqual([
        "prepare",
        "apply",
        "lookup",
        "verify",
      ]);
      expect(requests[2].query).toEqual(requests[1].request.operationId);
    });
  },
);
test(
  "AI approvals remain scoped when switching tasks or enabling terminal highlighting",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("Codex request selection, one-off decisions and key display", async () => {
      const approvals = ["one", "two"].map((id) => ({
        requestId: id,
        decision: "pending",
        expiresAtMs: Date.now() + 60000,
        context: {
          tool: "codex",
          sessionId: id,
          summary: "查看工作区 " + id,
          event: "PermissionRequest",
          toolName: "Read",
          cwd: "workspace",
        },
      }));
      await openHooks(page, {
        sessions: [
          {
            host: "t3Code",
            tool: "codex",
            sessionId: "one",
            status: "waiting",
            event: "PermissionRequest",
            cwd: "/workspace",
            updatedAtMs: Date.now(),
          },
        ],
        approvals,
      });
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("F · HID 9");
      await expect(dialog).toContainText("T3 Code · Codex");
      await dialog.getByText("用实体键处理此项").last().click();
      await dialog.getByText("交还工具", { exact: true }).first().click();
      await expect(
        dialog.getByRole("button", { name: "批准本次" }).first(),
      ).not.toHaveCSS("background-color", "rgb(246, 246, 248)");
      await auditLayout(page, "approvals");
      expect(await commands(page)).toEqual([
        { method: "hooks.select", requestId: "two", learning: null },
        { method: "hooks.decide", requestId: "one", decision: "defer" },
      ]);
    });

    await test.step("terminal highlighting is optional and does not grant approval or ask for permission on enable", async () => {
      await openWorkspace(page);
      await openHooks(page, {}, ["hooks.foreground"]);
      const control = page.getByLabel("跟随前台终端高亮任务");
      await expect(control).not.toBeChecked();
      await control.check();
      await expect(page.getByText("拖拽授权终端高亮")).toBeVisible();
      expect(await commands(page)).toEqual([
        { cmd: "terminal_control", action: "enable" },
      ]);
      await page.getByText("拖拽授权终端高亮").click();
      expect((await commands(page)).at(-1)).toEqual({
        cmd: "system_open_settings",
        pane: "terminalAccessibility",
      });
      await control.uncheck();
      await expect(page.getByText("拖拽授权终端高亮")).toHaveCount(0);
      expect(await commands(page)).toHaveLength(3);
    });

    await test.step("selecting multi-task display requires confirmation on the bound device", async () => {
      await openWorkspace(page);
      await openHooks(page);
      await press(page, "切换到多任务");
      expect(await commands(page)).toEqual([]);
      await press(page, "确认写入");
      await expect
        .poll(() => commands(page))
        .toEqual([{ action: "presentation", multi: true }]);
      await expect(page.getByText(/已收到多任务显示命令/)).toBeVisible();
    });
  },
);
