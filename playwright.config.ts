import { defineConfig } from "@playwright/test"

const port = 3100
// Point PLAYWRIGHT_BASE_URL at a server you already run; otherwise Playwright starts the production build.
const externalServer = process.env.PLAYWRIGHT_BASE_URL

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: externalServer ?? `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  webServer: externalServer ? undefined : {
    // Requires `npm run build` first; browser tests always run against the production output.
    command: `npx next start -p ${port}`,
    url: `http://127.0.0.1:${port}/dashboard`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
