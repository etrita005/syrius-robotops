import { defineConfig } from "vitest/config";

export default defineConfig({
  css: { preprocessorOptions: { scss: { api: "modern" } } },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      reporter: ["text", "html"],
    },
  },
});
