import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.js", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.js"],
    environment: "node",
    // integration tests share one database: run files one after another
    fileParallelism: false,
    testTimeout: 20000,
  },
});
