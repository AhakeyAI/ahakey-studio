import { existsSync } from "node:fs";
import { chromium, defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:1420";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
  (!process.env.CI &&
  !existsSync(chromium.executablePath()) &&
  existsSync(chrome)
    ? chrome
    : undefined);

export default defineConfig({
  testDir: "./tests/ui",
  fullyParallel: true,
  use: {
    baseURL,
    // Seed existing users once per context. Reloads must use the app's saved state.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [{ name: "ahakey.studio.setup.v1", value: "seen" }],
        },
      ],
    },
    viewport: { width: 1120, height: 800 },
    launchOptions: { executablePath },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
