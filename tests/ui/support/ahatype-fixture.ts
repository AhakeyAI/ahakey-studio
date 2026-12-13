import { expect, type Page } from "@playwright/test";
import { installRuntime, type Harness } from "./runtime-fixture";
export async function setup(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("ahakey.studio.setup.v1", "seen"),
  );
  await installRuntime(page, false, 2, false, true);
  await page.goto("/");
  await expect(
    page.getByText("已知 16 / 16 个键位", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    const h = (window as unknown as { studioTest: Harness }).studioTest;
    h.updateVoice({ routes: {} });
    h.updateAhaType({});
  });
}
export async function login(page: Page) {
  await page.getByLabel("手机号", { exact: true }).fill("test-phone");
  await page.getByLabel("密码", { exact: true }).fill("synthetic-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByText("会员有效", { exact: true })).toBeVisible();
}
