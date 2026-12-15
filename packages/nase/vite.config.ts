import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "nase",
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
