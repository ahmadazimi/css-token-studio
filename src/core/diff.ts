import { isAliasValue } from "./alias";
import { isValidColorValue, isValidHexColor, normalizeHex } from "./contrast";
import {
  makeScopeKey,
  parseScopeKey,
  type ScopedTokenSnapshot,
  type TokenDefinition,
  type TokenDiffEntry,
  type TokenMap,
  type TokenScope,
} from "./types";

const TOKEN_ID_RE = /^--[a-z0-9-]+$/i;
const FORBIDDEN_VALUE_RE = /[;{}]|\/\*|\*\/|[\r\n]|@import|url\(|expression\(/i;
const MAX_TOKEN_VALUE_LENGTH = 240;

export function validateTokenKey(key: string): string | null {
  if (!TOKEN_ID_RE.test(key)) {
    return `Invalid token identifier "${key}". Must match --custom-property-name.`;
  }
  return null;
}

export function validateTokenValue(
  key: string,
  value: string,
  definition?: TokenDefinition
): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return `Value for ${key} cannot be empty.`;
  }
  if (trimmed.length > MAX_TOKEN_VALUE_LENGTH) {
    return `Value for ${key} exceeds maximum length (${MAX_TOKEN_VALUE_LENGTH} chars).`;
  }
  if (FORBIDDEN_VALUE_RE.test(trimmed)) {
    return `Value for ${key} contains forbidden CSS syntax.`;
  }
  if (
    definition?.valueType === "color" &&
    !isValidColorValue(trimmed) &&
    !isAliasValue(trimmed)
  ) {
    return `Color token ${key} must be a valid CSS color (#RGB, #RRGGBB, oklch(), hsl(), rgb(), or var(--alias)).`;
  }
  return null;
}

export function normalizeTokenValue(
  value: string,
  definition?: TokenDefinition
): string {
  const trimmed = value.trim();
  if (definition?.valueType === "color" && isValidHexColor(trimmed)) {
    return normalizeHex(trimmed) ?? trimmed;
  }
  return trimmed;
}

export function computeScopedDiff(params: {
  baseline: ScopedTokenSnapshot;
  current: ScopedTokenSnapshot;
  definitions: TokenDefinition[];
  filterScope?: TokenScope;
}): TokenDiffEntry[] {
  const { baseline, current, definitions, filterScope } = params;
  const defById = new Map<string, TokenDefinition>(
    definitions.map((def) => [def.id, def])
  );
  const scopeKeys = new Set<string>([
    ...Object.keys(baseline),
    ...Object.keys(current),
  ]);

  const filterKey = filterScope ? makeScopeKey(filterScope) : null;
  const diffs: TokenDiffEntry[] = [];

  for (const scopeKey of scopeKeys) {
    if (filterKey && scopeKey !== filterKey) {
      continue;
    }
    const baseMap = baseline[scopeKey] ?? {};
    const currMap = current[scopeKey] ?? {};
    const allKeys = new Set<string>([
      ...Object.keys(baseMap),
      ...Object.keys(currMap),
    ]);
    const scope = parseScopeKey(scopeKey);

    for (const tokenId of allKeys) {
      const def = defById.get(tokenId);
      const beforeRaw = baseMap[tokenId] ?? "";
      const afterRaw = currMap[tokenId] ?? "";
      const before = beforeRaw ? normalizeTokenValue(beforeRaw, def) : "";
      const after = afterRaw ? normalizeTokenValue(afterRaw, def) : "";
      if (before !== after) {
        diffs.push({
          tokenId,
          label: def?.label ?? tokenId,
          group: def?.group ?? "custom",
          category: def?.category ?? "custom",
          scopeKey,
          scope,
          before,
          after,
        });
      }
    }
  }

  return diffs.sort((a, b) => a.tokenId.localeCompare(b.tokenId));
}

export interface ParsedPatchResult {
  ok: true;
  tokens: TokenMap;
  targetBrand?: string;
  targetTheme?: "light" | "dark";
  targetLocale?: string;
}

export interface ParsedPatchError {
  ok: false;
  errors: string[];
}

export type PatchParseOutcome = ParsedPatchResult | ParsedPatchError;

/**
 * Parses either:
 * 1. Structured JSON patch: { "version": 1, "brand"?: "...", "theme"?: "light"|"dark", "locale"?: "...", "tokens": { "--ds-...": "#..." } }
 *    or raw JSON object: { "--ds-...": "#..." }
 * 2. Line-based patch: `--ds-brand-primary -> #4338CA` or `--ds-brand-primary: #4338CA;`
 */
export function parseIncomingTokenPatch(
  rawInput: string,
  definitions: TokenDefinition[]
): PatchParseOutcome {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, errors: ["Patch input is empty."] };
  }

  const defById = new Map<string, TokenDefinition>(
    definitions.map((def) => [def.id, def])
  );
  const errors: string[] = [];
  const extracted: TokenMap = {};
  let targetBrand: string | undefined;
  let targetTheme: "light" | "dark" | undefined;
  let targetLocale: string | undefined;

  // Strip optional markdown code fences if the user pasted straight from an AI reply
  const unfenced = trimmed
    .replace(/^```(?:json|css|text)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();

  if (unfenced.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(unfenced);
    } catch (err) {
      return {
        ok: false,
        errors: [
          `Invalid JSON patch: ${err instanceof Error ? err.message : "parse error"}`,
        ],
      };
    }

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, errors: ["JSON patch root must be an object."] };
    }

    const record = parsed as Record<string, unknown>;
    if (typeof record["brand"] === "string") {
      targetBrand = record["brand"];
    }
    if (record["theme"] === "light" || record["theme"] === "dark") {
      targetTheme = record["theme"];
    }
    if (typeof record["locale"] === "string") {
      targetLocale = record["locale"];
    }

    const tokenSource =
      typeof record["tokens"] === "object" &&
      record["tokens"] !== null &&
      !Array.isArray(record["tokens"])
        ? (record["tokens"] as Record<string, unknown>)
        : record;

    for (const [key, val] of Object.entries(tokenSource)) {
      if (
        tokenSource === record &&
        ["version", "brand", "theme", "locale", "notes", "summary"].includes(key)
      ) {
        continue;
      }
      if (typeof val !== "string") {
        errors.push(`Token "${key}" must map to a string value.`);
        continue;
      }
      const keyErr = validateTokenKey(key);
      if (keyErr) {
        errors.push(keyErr);
        continue;
      }
      const def = defById.get(key);
      const valErr = validateTokenValue(key, val, def);
      if (valErr) {
        errors.push(valErr);
        continue;
      }
      extracted[key] = normalizeTokenValue(val, def);
    }
  } else {
    const lines = unfenced.split(/\r?\n/);
    for (const line of lines) {
      const clean = line.trim();
      if (!clean || clean.startsWith("/*") || clean.startsWith("//") || clean.startsWith("#")) {
        continue;
      }
      const arrowMatch = /^(--[a-z0-9-]+)\s*(?:->|=>|:)\s*(.+?);?$/i.exec(clean);
      if (!arrowMatch?.[1] || !arrowMatch[2]) {
        errors.push(`Unrecognized patch line: "${clean}"`);
        continue;
      }
      const key = arrowMatch[1];
      const val = arrowMatch[2].trim();
      const keyErr = validateTokenKey(key);
      if (keyErr) {
        errors.push(keyErr);
        continue;
      }
      const def = defById.get(key);
      const valErr = validateTokenValue(key, val, def);
      if (valErr) {
        errors.push(valErr);
        continue;
      }
      extracted[key] = normalizeTokenValue(val, def);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (Object.keys(extracted).length === 0) {
    return { ok: false, errors: ["No valid CSS custom property tokens found in patch."] };
  }

  return {
    ok: true,
    tokens: extracted,
    targetBrand,
    targetTheme,
    targetLocale,
  };
}
