import type { TokenAdapter } from "../core/types";
import { cssTailwindAdapter } from "./css-tailwind-adapter";
import { dtcgJsonAdapter } from "./dtcg-json-adapter";

export * from "./css-tailwind-adapter";
export * from "./dtcg-json-adapter";
export * from "./docs-markdown-sync";

export type TokenSourceFormat = "tailwind-v4" | "css" | "dtcg-json";

export function getTokenAdapter(format?: TokenSourceFormat): TokenAdapter {
  if (format === "dtcg-json") {
    return dtcgJsonAdapter;
  }
  return cssTailwindAdapter;
}

