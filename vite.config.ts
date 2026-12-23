import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: ["AGENT.md", "coverage/**", "design.md", "dist/**"],
  },

  lint: {
    ignorePatterns: ["coverage/**", "dist/**", "node_modules/**"],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      "typescript/no-base-to-string": "off",
      "typescript/restrict-template-expressions": "off",
      "typescript/no-unnecessary-type-assertion": "error",
    },
  },
  test: {
    projects: [
      "./packages/nase",
      "./packages/jsx",
      "./packages/router",
      "./packages/jsx-adapter/shiki",
      "./packages/adapter-hono",
      "./packages/revision",
      "./packages/vite-plugin",
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts", "packages/jsx-adapter/*/src/**/*.ts"],
      exclude: ["packages/*/src/**/*.d.ts", "packages/jsx-adapter/*/src/**/*.d.ts"],
      reporter: ["text", "html"],
      thresholds: {
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
  pack: {
    workspace: ["packages/*", "packages/jsx-adapter/*"],
    format: ["esm"],
    dts: true,
    platform: "neutral",
    target: "es2022",
    sourcemap: true,
  },
});
