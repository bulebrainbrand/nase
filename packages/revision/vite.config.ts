import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts"],
  },
  test: {
    name: "@nase/revision",
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
