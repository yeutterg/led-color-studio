import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const baseURL = "http://127.0.0.1:3877";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  use: { baseURL, channel: process.env.STUDIO_BROWSER_CHANNEL || undefined },
  webServer: {
    command: "npm run dev -- -p 3877",
    url: baseURL,
    reuseExistingServer: false,
    env: {
      LED_STUDIO_GROUPS: mkdtempSync(path.join(tmpdir(), "studio-browser-")),
    },
  },
});
