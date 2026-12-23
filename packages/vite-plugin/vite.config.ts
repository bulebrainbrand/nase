import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/production-strict.ts"],
  },
  test: {
    name: "@nase/vite-plugin",
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
