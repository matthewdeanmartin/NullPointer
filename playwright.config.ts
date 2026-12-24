import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Give parallel runs different ports. Each run gets its own profile.
const port = process.env["E2E_PORT"] ?? "4397";
const baseURL = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  // Every test shares one profile, including its active model.
  workers: 1,
  use: {
    baseURL,
    // The same look in December and on April 1.
    storageState: {
      cookies: [],
      origins: [
        { origin: baseURL, localStorage: [{ name: "look", value: "off" }] },
      ],
    },
  },
  webServer: {
    command: "node server/start.ts",
    env: {
      PORT: port,
      NO_OPEN: "1",
      NULLPOINTER_OFFLINE: "1",
      NULLPOINTER_HOME: mkdtempSync(join(tmpdir(), "np-browser-")),
    },
    url: baseURL,
  },
  timeout: 30000,
  expect: { timeout: 4500 },
});
