import type {
  ScopedTokenSnapshot,
  ScopedTokenUpdate,
  ThemeMode,
  TokenDefinition,
  TokenMap,
} from "./types";

const BASE_SCOPE = "default::light";

export function getThemeScopeKey(theme: ThemeMode): string {
  return `default::${theme}`;
}

export function getLocaleScopeKey(localeCode: string): string {
  return `default::light::${localeCode}`;
}

/**
 * Resolves effective tokens for preview & editing:
 * 1. Base non-color tokens from `default::light` (theme-invariant)
 * 2. Active theme (`default::light` or `default::dark`) tokens
 * 3. Active locale overrides (`default::light::<locale>`) if present
 */
export function resolveEffectiveTokens(params: {
  tokensByScope: ScopedTokenSnapshot;
  theme: ThemeMode;
  localeCode: string;
  defById: Map<string, TokenDefinition>;
}): TokenMap {
  const { tokensByScope, theme, localeCode, defById } = params;
  const base = tokensByScope[BASE_SCOPE] ?? {};
  const themeKey = getThemeScopeKey(theme);
  const themeTokens = tokensByScope[themeKey] ?? {};
  const localeTokens = tokensByScope[getLocaleScopeKey(localeCode)] ?? {};

  const result: TokenMap = {};
  if (themeKey !== BASE_SCOPE) {
    for (const [k, v] of Object.entries(base)) {
      if (defById.get(k)?.valueType !== "color") {
        result[k] = v;
      }
    }
  } else {
    Object.assign(result, base);
  }

  Object.assign(result, themeTokens);
  Object.assign(result, localeTokens);
  return result;
}

/**
 * Determines which scope key an edit should write to:
 * - If the active locale explicitly overrides this token (e.g. `:lang(fa)` font/leading), edit that locale scope.
 * - Else if the token is a color, edit the active theme scope (`default::light` or `default::dark`).
 * - Else edit the theme-invariant base scope (`default::light`).
 */
export function resolveTargetScopeForEdit(params: {
  tokenId: string;
  theme: ThemeMode;
  localeCode: string;
  tokensByScope: ScopedTokenSnapshot;
  defById: Map<string, TokenDefinition>;
}): string {
  const { tokenId, theme, localeCode, tokensByScope, defById } = params;
  const localeKey = getLocaleScopeKey(localeCode);
  const localeMap = tokensByScope[localeKey];
  if (localeMap && Object.prototype.hasOwnProperty.call(localeMap, tokenId)) {
    return localeKey;
  }
  const isColor = defById.get(tokenId)?.valueType === "color";
  return isColor ? getThemeScopeKey(theme) : BASE_SCOPE;
}

export function hasAnyScopeChanges(
  draftTokens: ScopedTokenSnapshot,
  diskTokens: ScopedTokenSnapshot
): boolean {
  const allScopes = new Set([
    ...Object.keys(draftTokens),
    ...Object.keys(diskTokens),
  ]);
  for (const sKey of allScopes) {
    const curr = draftTokens[sKey] ?? {};
    const disk = diskTokens[sKey] ?? {};
    for (const key of new Set([...Object.keys(curr), ...Object.keys(disk)])) {
      if ((curr[key] ?? "") !== (disk[key] ?? "")) return true;
    }
  }
  return false;
}

export function buildScopedUpdatesFromSnapshot(
  snapshot: ScopedTokenSnapshot
): ScopedTokenUpdate[] {
  const updates: ScopedTokenUpdate[] = [];
  for (const [scopeKey, tokens] of Object.entries(snapshot)) {
    if (Object.keys(tokens).length === 0) continue;
    const parts = scopeKey.split("::");
    const theme: ThemeMode = parts[1] === "dark" ? "dark" : "light";
    const locale = parts[2];
    updates.push({
      scope: locale
        ? { brand: "default", theme, locale }
        : { brand: "default", theme },
      tokens,
    });
  }
  return updates;
}
