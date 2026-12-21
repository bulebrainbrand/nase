import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "@nase/revision",
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
