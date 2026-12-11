import { resolveTokenValue } from "../core/alias";
import { isValidColorValue } from "../core/contrast";
import {
  makeScopeKey,
  type ParsedTokenSource,
  type ScopeSelectorRule,
  type ScopedTokenSnapshot,
  type ScopedTokenUpdate,
  type TokenAdapter,
  type TokenDefinition,
  type TokenMap,
} from "../core/types";

export const DTCG_EXTENSION_KEY = "dev.cssTokenStudio";

export interface DtcgTokenLeaf {
  $value: string | number;
  $type?: "color" | "fontFamily" | "dimension" | "number" | "string";
  $description?: string;
  $extensions?: Record<string, unknown>;
}

export interface DtcgTokenGroup {
  $type?: DtcgTokenLeaf["$type"];
  $description?: string;
  [key: string]: DtcgTokenLeaf | DtcgTokenGroup | string | undefined;
}

function isDtcgLeaf(node: unknown): node is DtcgTokenLeaf {
  return (
    typeof node === "object" &&
    node !== null &&
    "$value" in node &&
    (typeof (node as DtcgTokenLeaf).$value === "string" ||
      typeof (node as DtcgTokenLeaf).$value === "number")
  );
}

function toDtcgType(
  def?: TokenDefinition,
  value?: string
): DtcgTokenLeaf["$type"] {
  if (def) {
    if (def.valueType === "color") return "color";
    if (def.valueType === "fontFamily") return "fontFamily";
    if (def.valueType === "dimension") return "dimension";
    if (def.valueType === "number") return "number";
    return "string";
  }
  if (value && isValidColorValue(value)) return "color";
  return "string";
}

function deriveCssVarName(
  key: string,
  pathSegments: string[],
  ext?: { cssVariable?: string }
): string {
  if (typeof ext?.cssVariable === "string" && ext.cssVariable.startsWith("--")) {
    return ext.cssVariable;
  }
  if (key.startsWith("--")) {
    return key;
  }
  return `--${[...pathSegments, key].join("-")}`.replace(/[^a-zA-Z0-9_-]/g, "-");
}

/**
 * Serializes a flat CSS custom property map into W3C Design Tokens (DTCG) JSON format.
 */
export function exportToDtcgJson(
  tokens: TokenMap,
  definitions: TokenDefinition[]
): DtcgTokenGroup {
  const defById = new Map<string, TokenDefinition>(
    definitions.map((def) => [def.id, def])
  );
  const root: DtcgTokenGroup = {};

  for (const [tokenId, value] of Object.entries(tokens).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const def = defById.get(tokenId);
    const groupName = def?.group ?? "custom";
    const keyName = tokenId.replace(/^--/, "");

    const existingGroup = root[groupName];
    const groupNode: DtcgTokenGroup =
      existingGroup && typeof existingGroup === "object" && !isDtcgLeaf(existingGroup)
        ? existingGroup
        : {};
    root[groupName] = groupNode;

    const leaf: DtcgTokenLeaf = {
      $value: value,
      $type: toDtcgType(def, value),
      ...(def?.description ? { $description: def.description } : {}),
      $extensions: {
        [DTCG_EXTENSION_KEY]: {
          cssVariable: tokenId,
          ...(def?.themeAlias ? { tailwindThemeAlias: def.themeAlias } : {}),
        },
      },
    };
    groupNode[keyName] = leaf;
  }

  return root;
}

/**
 * Parses a W3C Design Tokens (DTCG) JSON document back into a flat CSS custom property map
 * and auto-discovered TokenDefinition list, honoring W3C DTCG group-level `$type` inheritance.
 */
export function parseFromDtcgJson(jsonInput: string | DtcgTokenGroup): {
  tokens: TokenMap;
  definitions: TokenDefinition[];
} {
  const parsed: unknown =
    typeof jsonInput === "string" ? JSON.parse(jsonInput) : jsonInput;

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("W3C DTCG JSON root must be an object.");
  }

  const tokens: TokenMap = {};
  const rawLeaves: Array<{
    cssVar: string;
    key: string;
    pathSegments: string[];
    stringVal: string;
    dtcgType?: DtcgTokenLeaf["$type"];
    description?: string;
    themeAlias?: string;
  }> = [];

  function walk(
    node: Record<string, unknown>,
    pathSegments: string[],
    inheritedType?: DtcgTokenLeaf["$type"]
  ): void {
    const nodeType =
      typeof node.$type === "string"
        ? (node.$type as DtcgTokenLeaf["$type"])
        : inheritedType;

    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith("$")) continue;
      if (isDtcgLeaf(child)) {
        const ext = child.$extensions?.[DTCG_EXTENSION_KEY] as
          | { cssVariable?: string; tailwindThemeAlias?: string }
          | undefined;
        const cssVar = deriveCssVarName(key, pathSegments, ext);
        const stringVal = String(child.$value);
        tokens[cssVar] = stringVal;
        rawLeaves.push({
          cssVar,
          key,
          pathSegments,
          stringVal,
          dtcgType: child.$type ?? nodeType,
          description: child.$description,
          themeAlias: ext?.tailwindThemeAlias,
        });
      } else if (typeof child === "object" && child !== null && !Array.isArray(child)) {
        walk(child as Record<string, unknown>, [...pathSegments, key], nodeType);
      }
    }
  }

  walk(parsed as Record<string, unknown>, [], undefined);

  const definitions: TokenDefinition[] = rawLeaves.map((leaf) => {
    const resolvedVal = resolveTokenValue(leaf.stringVal, tokens);
    const valueType =
      leaf.dtcgType === "color"
        ? "color"
        : leaf.dtcgType === "fontFamily"
          ? "fontFamily"
          : leaf.dtcgType === "dimension"
            ? "dimension"
            : leaf.dtcgType === "number"
              ? "number"
              : isValidColorValue(resolvedVal)
                ? "color"
                : "string";

    const category =
      valueType === "color"
        ? "color"
        : valueType === "fontFamily" ||
            leaf.cssVar.includes("leading") ||
            leaf.cssVar.includes("tracking")
          ? "typography"
          : leaf.cssVar.includes("radius")
            ? "radius"
            : valueType === "dimension"
              ? "spacing"
              : "custom";

    return {
      id: leaf.cssVar,
      label: leaf.key
        .replace(/^--/, "")
        .replace(/^ds-/, "")
        .split("-")
        .map((part) => (part[0] ? part[0].toUpperCase() + part.slice(1) : part))
        .join(" "),
      group: leaf.pathSegments[0] ?? "tokens",
      category,
      valueType,
      description: leaf.description,
      themeAlias: leaf.themeAlias,
    };
  });

  return { tokens, definitions };
}

export class DtcgJsonTokenAdapter implements TokenAdapter {
  readonly id = "dtcg-json";
  readonly name = "W3C Design Tokens (DTCG) JSON Adapter";

  parse(source: string, selectorRules: ScopeSelectorRule[]): ParsedTokenSource {
    const { tokens, definitions } = parseFromDtcgJson(source);
    const tokensByScope: ScopedTokenSnapshot = {};

    const defaultLightRule = selectorRules.find(
      (rule) => rule.scope.theme === "light" && !rule.scope.locale
    );
    const lightScopeKey = defaultLightRule
      ? makeScopeKey(defaultLightRule.scope)
      : makeScopeKey({ brand: "default", theme: "light" });

    tokensByScope[lightScopeKey] = tokens;

    const themeAliases: Record<string, string> = {};
    for (const def of definitions) {
      if (def.themeAlias) {
        themeAliases[def.id] = def.themeAlias;
      }
    }

    return {
      tokensByScope,
      themeAliases,
      discoveredDefinitions: definitions,
    };
  }

  discover(source: string): TokenDefinition[] {
    return parseFromDtcgJson(source).definitions;
  }

  serialize(
    source: string,
    updates: ScopedTokenUpdate[],
    _selectorRules: ScopeSelectorRule[]
  ): string {
    const parsed: unknown = JSON.parse(source);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("W3C DTCG JSON root must be an object.");
    }

    const doc = parsed as Record<string, unknown>;
    const mergedUpdates = new Map<string, string>();
    for (const update of updates) {
      for (const [tokenId, val] of Object.entries(update.tokens)) {
        mergedUpdates.set(tokenId, val);
      }
    }

    if (mergedUpdates.size === 0) {
      return source;
    }

    const updatedIds = new Set<string>();

    function walkAndPatch(
      node: Record<string, unknown>,
      pathSegments: string[]
    ): void {
      for (const [key, child] of Object.entries(node)) {
        if (key.startsWith("$")) continue;
        if (isDtcgLeaf(child)) {
          const ext = child.$extensions?.[DTCG_EXTENSION_KEY] as
            | { cssVariable?: string }
            | undefined;
          const cssVar = deriveCssVarName(key, pathSegments, ext);
          const nextValue = mergedUpdates.get(cssVar);
          if (nextValue !== undefined) {
            child.$value = nextValue;
            updatedIds.add(cssVar);
          }
        } else if (typeof child === "object" && child !== null && !Array.isArray(child)) {
          walkAndPatch(child as Record<string, unknown>, [...pathSegments, key]);
        }
      }
    }

    walkAndPatch(doc, []);

    for (const [tokenId, val] of mergedUpdates.entries()) {
      if (updatedIds.has(tokenId)) continue;
      const existingCustom = doc.custom;
      const customGroup: Record<string, unknown> =
        typeof existingCustom === "object" &&
        existingCustom !== null &&
        !isDtcgLeaf(existingCustom)
          ? (existingCustom as Record<string, unknown>)
          : {};
      doc.custom = customGroup;
      const keyName = tokenId.replace(/^--/, "");
      customGroup[keyName] = {
        $value: val,
        $type: toDtcgType(undefined, val),
        $extensions: {
          [DTCG_EXTENSION_KEY]: {
            cssVariable: tokenId,
          },
        },
      };
    }

    return `${JSON.stringify(doc, null, 2)}\n`;
  }
}

export const dtcgJsonAdapter = new DtcgJsonTokenAdapter();

