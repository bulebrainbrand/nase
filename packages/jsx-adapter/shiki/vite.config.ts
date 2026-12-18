import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "@nase/jsx-adapter-shiki",
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
