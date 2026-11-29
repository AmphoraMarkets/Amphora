import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a production build that points at a local HyperEVM fork (see .github/workflows/ci.yml).
 * The wallet is a test EIP-1193 provider (tests/e2e/wallet.ts) that signs by sending to the fork as an impersonated account.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, grep: /@mobile/ }
  ]
});
