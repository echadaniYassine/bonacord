import { defineConfig, devices } from "@playwright/test";

// End-to-end checks in a real browser (milestone 9): accessibility with axe,
// keyboard use, and the main screens on desktop and phone sizes.
// They run against the production build (`next start`) and a database of
// their own, seeded with the demo data: `npm run db:fresh:e2e` first.
// The tests only read, so one seed serves every run.
try {
  process.loadEnvFile(".env");
} catch {
  // CI provides the variables directly
}

const PORT = 3100;
// Locally a Chromium may already be installed elsewhere; CI uses `npx playwright install chromium`.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.e2e.js",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    // The server connects as the least-privilege app role, like production.
    env: {
      DATABASE_URL: process.env.E2E_APP_DATABASE_URL ?? process.env.E2E_DATABASE_URL ?? "",
      APP_DATABASE_URL: process.env.E2E_APP_DATABASE_URL ?? process.env.E2E_DATABASE_URL ?? "",
      DEMO_MODE: "1",
    },
  },
});
