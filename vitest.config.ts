import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each test opens real databases, and shared CI disks can be very slow.
    ...{ testTimeout: 30_000, hookTimeout: 30_000 },
    coverage: {
      include: ["server/**/*.ts", "contracts/**/*.ts"],
      exclude: [
        "**/*.test.ts",
        // These run as programs of their own, which this cannot measure. The
        // desktop, restore and browser tests start them for real.
        "server/{bench,bench-bots,build,checkup,commit,demo,desktop,local,pages,render,restore,start}.ts",
      ],
      reporter: ["text"],
      skipFull: true,
      // A floor, not a goal. Raise it when the real numbers move up.
      thresholds: { statements: 88, branches: 82, functions: 86, lines: 88 },
    },
  },
});
