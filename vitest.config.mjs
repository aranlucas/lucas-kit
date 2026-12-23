import { join } from "node:path";
import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    env: {
      PI_PACKAGE_DIR:
        process.env.PI_PACKAGE_DIR ||
        join(import.meta.dirname, "node_modules/@earendil-works/pi-coding-agent"),
      PSTACK_REQUIRE_PNPM_SKILLS: "1",
      PSTACK_PI_REQUIRE_CATALOG: "1",
      PSTACK_PI_REQUIRE_RUNTIME: "1",
    },
    include: ["test/**/*.test.mjs"],
    environment: "node",
    maxWorkers: Math.min(4, availableParallelism()),
    testTimeout: 5_000,
    hookTimeout: 5_000,
  },
});
