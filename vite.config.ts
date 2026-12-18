// @ts-ignore
import { dirname } from "node:path";
// @ts-ignore
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, type TestProjectConfiguration, type TestUserConfig } from "vite-plus";

// Inline projects need object or function entries, never config file paths: @mizchi/mutator-vitest
// attaches its instrument plugin to the entries it wraps, and plugins named by a config path are not
// wrapped. Each function entry loads its package config by absolute URL, so it stays outside the Vite
// server's watcher: a watched config is re-imported with a fresh URL, and its module-level test options
// would then land in the root config.
const packageConfigUrlOf = (packageName: string) =>
  pathToFileURL(fileURLToPath(new URL(`./packages/${packageName}/vite.config.ts`, import.meta.url)))
    .href;

const createPackageProject = (packageName: string): TestProjectConfiguration => {
  const configUrl = packageConfigUrlOf(packageName);
  // @ts-expect-error
  return async (environment: { name?: string }) => {
    const packageConfig = (await import(configUrl)).default as {
      plugins?: unknown[];
      test: TestUserConfig;
    };
    return {
      root: dirname(fileURLToPath(configUrl)),
      plugins: packageConfig.plugins,
      test: {
        ...packageConfig.test,
        name: environment.name,
        environment: packageConfig.test.environment,
        include: packageConfig.test.include,
      },
    };
  };
};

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
      createPackageProject("nase"),
      createPackageProject("jsx"),
      createPackageProject("router"),
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      exclude: ["packages/*/src/**/*.d.ts"],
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
    workspace: ["packages/*"],
    format: ["esm"],
    dts: true,
    platform: "neutral",
    target: "es2022",
    sourcemap: true,
  },
});
