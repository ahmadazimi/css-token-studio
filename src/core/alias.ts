import type { TokenMap } from "./types";

const CSS_VAR_RE = /^var\(\s*(--[a-z0-9-]+)\s*(?:,\s*(.+?)\s*)?\)$/i;
const DTCG_ALIAS_RE = /^\{([a-z0-9_.-]+)\}$/i;

/**
 * Resolves CSS `var(--token, fallback)` and W3C DTCG `{group.token}` aliases
 * with cycle detection so semantic-over-primitive token layers work in color
 * classification, role inference, and WCAG contrast auditing.
 */
export function resolveTokenValue(
  rawValue: string,
  tokens: TokenMap,
  visited: Set<string> = new Set(),
  maxDepth = 12
): string {
  let current = rawValue.trim();
  let depth = 0;

  while (depth < maxDepth) {
    const cssMatch = CSS_VAR_RE.exec(current);
    if (cssMatch?.[1]) {
      const refKey = cssMatch[1];
      const fallback = cssMatch[2]?.trim();
      if (visited.has(refKey)) {
        return fallback ?? current;
      }
      visited.add(refKey);
      const target = tokens[refKey];
      if (typeof target === "string" && target.trim().length > 0) {
        current = target.trim();
        depth += 1;
        continue;
      }
      if (fallback) {
        current = fallback;
        depth += 1;
        continue;
      }
      return current;
    }

    const dtcgMatch = DTCG_ALIAS_RE.exec(current);
    if (dtcgMatch?.[1]) {
      const pathKey = dtcgMatch[1];
      const candidates = [
        `--${pathKey.replace(/\./g, "-")}`,
        `--${pathKey.split(".").pop() ?? pathKey}`,
      ];
      let resolved: string | undefined;
      for (const candidate of candidates) {
        if (!visited.has(candidate) && typeof tokens[candidate] === "string") {
          visited.add(candidate);
          resolved = tokens[candidate]!.trim();
          break;
        }
      }
      if (resolved) {
        current = resolved;
        depth += 1;
        continue;
      }
      return current;
    }

    break;
  }

  return current;
}

export function isAliasValue(rawValue: string): boolean {
  const trimmed = rawValue.trim();
  return CSS_VAR_RE.test(trimmed) || DTCG_ALIAS_RE.test(trimmed);
}
