import type { Page } from "@playwright/test";

// Keep the installed native bridge but start the next visit with a clean workspace.
// Reloads within a visit still exercise real draft and session persistence.
export async function clearWorkspace(page: Page) {
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("ahakey.studio.setup.v1", "seen");
  });
}
