import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "@nase/adapter-hono",
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
