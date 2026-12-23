import { defineConfig } from "vitest/config";

export default defineConfig({
  // Each test opens real databases, and shared CI disks can be very slow.
  test: { testTimeout: 30_000, hookTimeout: 30_000 },
});
