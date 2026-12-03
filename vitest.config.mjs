import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["test/**/*.test.mjs"],
    environment: "node",
    maxWorkers: Math.min(4, availableParallelism()),
    testTimeout: 5_000,
    hookTimeout: 5_000,
  },
});
