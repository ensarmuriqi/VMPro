import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:3100";

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_ADMIN_EMAIL || !process.env.TEST_ADMIN_PASSWORD) {
  throw new Error("Set TEST_DATABASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD for a dedicated test database.");
}
if (!process.env.TEST_PRIVATE_STORAGE_DIR) throw new Error("Set TEST_PRIVATE_STORAGE_DIR to a dedicated test directory.");

export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL,
    actionTimeout: 10_000,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "npm run start -- --port 3100",
    url: baseURL,
    timeout: 30_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      PRIVATE_STORAGE_DIR: process.env.TEST_PRIVATE_STORAGE_DIR,
      APP_ORIGIN: baseURL,
      SMTP_URL: "smtp://127.0.0.1:2526?allowInsecure=true",
      MAIL_FROM: "orders@example.test",
      ORDER_ALERT_EMAIL: "owner@example.test",
    },
  },
});
