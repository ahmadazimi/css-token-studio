import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "core/index": "src/core/index.ts",
    "adapters/index": "src/adapters/index.ts",
    "server/index": "src/server/index.ts",
    cli: "src/cli/index.ts",
  },
  format: ["esm"],
  dts: true,
  clean: true,
  sourcemap: true,
  target: "node20",
  splitting: false,
  external: [
    "culori",
    "culori/fn",
    "jiti",
    "ws",
  ],
});
