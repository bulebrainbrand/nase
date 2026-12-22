import type { Plugin } from "vite";

export default function naseProductionStrict(): Plugin {
  return {
    name: "nase:production-strict",
    config: () => ({
      resolve: {
        alias: [{ find: /^nase$/, replacement: "nase/dev" }],
      },
      ssr: {
        noExternal: [/^nase$/, /^@nase\//],
      },
    }),
  };
}
