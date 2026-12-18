import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "@nase/jsx",
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
