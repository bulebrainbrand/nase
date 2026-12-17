import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "@nase/router",
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
