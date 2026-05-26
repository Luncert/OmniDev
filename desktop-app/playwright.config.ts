import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./benchmark",
  testMatch: "**/*.bench.ts",
  reporter: [["list"], ["json", { outputFile: "benchmark/results.json" }]],
  use: {
    baseURL: "http://localhost:5174",
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npx vite --config vite.benchmark.ts",
    port: 5174,
    reuseExistingServer: false,
    timeout: 15000,
  },
});
