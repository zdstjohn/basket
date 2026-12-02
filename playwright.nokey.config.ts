import { defineConfig, devices } from "@playwright/test";

// The built app with NO Instacart key (INSTACART_FAKE emptied): proves Safeway shows nowhere.
// Run with: scripts/e2e-local.sh -c playwright.nokey.config.ts
export default defineConfig({
  testDir: "./e2e/nokey",
  globalSetup: "./e2e/global-setup.ts",
  outputDir: "./test-results/nokey",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3200" },
  projects: [{ name: "pixel-7", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "npm run start -- -p 3200",
    url: "http://localhost:3200",
    reuseExistingServer: false,
    timeout: 120_000,
    env: { INSTACART_FAKE: "", INSTACART_API_KEY: "", INSTACART_ENV: "" },
  },
});
