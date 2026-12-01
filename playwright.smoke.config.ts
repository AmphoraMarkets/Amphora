import { defineConfig, devices } from "@playwright/test";

/** Live-site test (tests/smoke) against SMOKE_URL, on a phone. */
export default defineConfig({
  testDir: "tests/smoke",
  timeout: 90_000,
  expect: { timeout: 30_000 },
  workers: 2,
  reporter: [["list"], ["json", { outputFile: "smoke-results.json" }]],
  use: { baseURL: process.env.SMOKE_URL ?? "https://amphora-seven.vercel.app", ...devices["Pixel 7"], trace: "retain-on-failure" }
});
