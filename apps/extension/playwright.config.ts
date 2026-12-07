import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  // One browser with the extension and one Hub per test file; files run one at a time.
  workers: 1,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
});
