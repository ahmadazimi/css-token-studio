import { resolveTokenValue } from "../core/alias";
import { isValidColorValue } from "../core/contrast";
import {
  makeScopeKey,
  type ParsedTokenSource,
  type ScopeSelectorRule,
  type ScopedTokenSnapshot,
  type ScopedTokenUpdate,
  type TokenAdapter,
  type TokenCategory,
  type TokenDefinition,
  type TokenMap,
  type TokenValueType,
} from "../core/types";

interface CssBlockSpan {
  selectorRaw: string;
  selectorsNormalized: string[];
  bodyStart: number;
  bodyEnd: number;
  blockStart: number;
  blockEnd: number;
  mediaContext?: string;
}

interface CssDeclarationSpan {
  name: string;
  value: string;
  valueStart: number;
  valueEnd: number;
}

function normalizeSelector(selector: string): string {
  return selector
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([,:>+~])\s*/g, "$1")
    .trim();
}

function splitSelectors(selectorRaw: string): string[] {
  const cleaned = selectorRaw.replace(/\/\*[\s\S]*?\*\//g, "");
  return cleaned
    .split(",")
    .map((part) => normalizeSelector(part))
    .filter((part) => part.length > 0);
}

function isDarkColorSchemeMedia(mediaContext?: string): boolean {
  return Boolean(
    mediaContext && /prefers-color-scheme\s*:\s*dark/i.test(mediaContext)
  );
}

function scanCssBlocksInRange(
  css: string,
  rangeStart: number,
  rangeEnd: number,
  mediaContext?: string
): CssBlockSpan[] {
  const blocks: CssBlockSpan[] = [];
  let i = rangeStart;
  let headerStart = rangeStart;

  while (i < rangeEnd) {
    const ch = css[i];
    const next = css[i + 1];

    // Skip block comments
    if (ch === "/" && next === "*") {
      const endComment = css.indexOf("*/", i + 2);
      if (endComment === -1 || endComment >= rangeEnd) break;
      i = endComment + 2;
      continue;
    }

    // Skip quoted strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      while (i < rangeEnd) {
        if (css[i] === "\\") {
          i += 2;
          continue;
        }
        if (css[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Semicolon outside a block (e.g., @import / @source) resets header start
    if (ch === ";") {
      i += 1;
      headerStart = i;
      continue;
    }

    if (ch === "{") {
      const selectorRaw = css.slice(headerStart, i).trim();
      const bodyStart = i + 1;
      let depth = 1;
      let j = bodyStart;

      while (j < rangeEnd && depth > 0) {
        const c = css[j];
        const cn = css[j + 1];
        if (c === "/" && cn === "*") {
          const endComment = css.indexOf("*/", j + 2);
          if (endComment === -1 || endComment >= rangeEnd) {
            j = rangeEnd;
            break;
          }
          j = endComment + 2;
          continue;
        }
        if (c === '"' || c === "'") {
          const quote = c;
          j += 1;
          while (j < rangeEnd) {
            if (css[j] === "\\") {
              j += 2;
              continue;
            }
            if (css[j] === quote) {
              j += 1;
              break;
            }
            j += 1;
          }
          continue;
        }
        if (c === "{") depth += 1;
        else if (c === "}") depth -= 1;
        j += 1;
      }

      if (depth === 0) {
        const bodyEnd = j - 1;
        const normalizedHeader = normalizeSelector(selectorRaw);

        // Recursively descend into wrapper at-rules (@layer, @media, @supports)
        if (
          normalizedHeader === "@layer" ||
          normalizedHeader.startsWith("@layer ") ||
          normalizedHeader.startsWith("@supports ")
        ) {
          blocks.push(...scanCssBlocksInRange(css, bodyStart, bodyEnd, mediaContext));
        } else if (normalizedHeader.startsWith("@media ")) {
          blocks.push(
            ...scanCssBlocksInRange(css, bodyStart, bodyEnd, normalizedHeader)
          );
        } else {
          blocks.push({
            selectorRaw,
            selectorsNormalized: splitSelectors(selectorRaw),
            bodyStart,
            bodyEnd,
            blockStart: headerStart,
            blockEnd: j,
            mediaContext,
          });
        }
      }
      i = j;
      headerStart = j;
      continue;
    }

    i += 1;
  }

  return blocks;
}

/**
 * Scans CSS rule blocks (including rules nested inside `@layer`, `@media`, and `@supports`)
 * while respecting comments and quoted strings.
 */
export function scanTopLevelCssBlocks(css: string): CssBlockSpan[] {
  return scanCssBlocksInRange(css, 0, css.length);
}

/**
 * Auto-detects light/dark theme selectors from a stylesheet when not explicitly configured.
 */
export function autoDetectThemeSelectors(css: string): {
  light: string[];
  dark: string[];
} {
  const blocks = scanTopLevelCssBlocks(css);
  const light = new Set<string>();
  const dark = new Set<string>();

  for (const block of blocks) {
    if (isDarkColorSchemeMedia(block.mediaContext)) {
      for (const sel of block.selectorsNormalized) {
        if (sel === ":root" || sel === "html" || sel === ":host") {
          dark.add(`@media (prefers-color-scheme: dark) ${sel}`);
        }
      }
      continue;
    }

    if (block.mediaContext) {
      continue;
    }

    for (const sel of block.selectorsNormalized) {
      if (
        sel.includes("dark") &&
        (sel.startsWith(":root") ||
          sel.startsWith(".dark") ||
          sel.startsWith("[data-theme") ||
          sel.startsWith("html"))
      ) {
        dark.add(sel);
      } else if (
        sel === ":root" ||
        sel.startsWith(":root[data-brand") ||
        sel === ':root[data-theme="light"]' ||
        sel === '[data-theme="light"]'
      ) {
        if (!sel.includes(":lang(") && !sel.includes("[lang=")) {
          light.add(sel);
        }
      }
    }
  }

  if (light.size === 0) light.add(":root");
  if (dark.size === 0) {
    dark.add(".dark");
    dark.add('[data-theme="dark"]');
  }

  return {
    light: Array.from(light),
    dark: Array.from(dark),
  };
}

/**
 * Scans CSS custom property declarations (`--prop: value;`) inside a block body.
 */
function scanCustomPropertyDeclarations(
  css: string,
  bodyStart: number,
  bodyEnd: number
): CssDeclarationSpan[] {
  const declarations: CssDeclarationSpan[] = [];
  let i = bodyStart;

  while (i < bodyEnd) {
    const ch = css[i];
    const next = css[i + 1];

    if (ch === "/" && next === "*") {
      const endComment = css.indexOf("*/", i + 2);
      if (endComment === -1 || endComment >= bodyEnd) break;
      i = endComment + 2;
      continue;
    }

    // Skip quoted strings so `--foo: bar` inside a string literal is never misparsed
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      while (i < bodyEnd) {
        if (css[i] === "\\") {
          i += 2;
          continue;
        }
        if (css[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      const nameStart = i;
      while (i < bodyEnd && /[a-zA-Z0-9_-]/.test(css[i] ?? "")) {
        i += 1;
      }
      const name = css.slice(nameStart, i);
      while (i < bodyEnd && /\s/.test(css[i] ?? "")) {
        i += 1;
      }
      if (css[i] !== ":") {
        continue;
      }
      i += 1;
      while (i < bodyEnd && /\s/.test(css[i] ?? "")) {
        i += 1;
      }
      const valueStart = i;
      while (i < bodyEnd) {
        const vc = css[i];
        if (vc === '"' || vc === "'") {
          const quote = vc;
          i += 1;
          while (i < bodyEnd) {
            if (css[i] === "\\") {
              i += 2;
              continue;
            }
            if (css[i] === quote) {
              i += 1;
              break;
            }
            i += 1;
          }
          continue;
        }
        if (vc === ";") {
          break;
        }
        i += 1;
      }
      const valueEnd = i;
      const value = css.slice(valueStart, valueEnd).trim();
      if (name.startsWith("--") && value.length > 0) {
        declarations.push({ name, value, valueStart, valueEnd });
      }
      if (css[i] === ";") {
        i += 1;
      }
      continue;
    }

    i += 1;
  }

  return declarations;
}

function inferTokenMetadata(
  id: string,
  value: string,
  themeAlias?: string
): TokenDefinition {
  const cleanName = id.replace(/^--(ds-|color-|font-|spacing-|radius-)?/, "");
  const label = cleanName
    .split("-")
    .map((part) => (part[0] ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");

  let category: TokenCategory = "custom";
  let valueType: TokenValueType = "string";
  let group = "discovered";
  let unit: string | undefined;

  if (isValidColorValue(value)) {
    category = "color";
    valueType = "color";
    if (id.includes("surface")) group = "surfaces";
    else if (id.includes("border")) group = "borders";
    else if (id.includes("ink") || id.includes("text")) group = "ink";
    else if (id.includes("brand") || id.includes("primary") || id.includes("accent")) {
      group = "brand";
    } else if (
      id.includes("status") ||
      id.includes("success") ||
      id.includes("warning") ||
      id.includes("error") ||
      id.includes("info")
    ) {
      group = "status";
    } else if (id.includes("geo") || id.includes("map")) group = "geospatial";
    else group = "colors";
  } else if (id.includes("font-size") || id.includes("text-size")) {
    category = "typography";
    valueType = "dimension";
    group = "typography";
    if (value.endsWith("rem")) unit = "rem";
    else if (value.endsWith("px")) unit = "px";
  } else if (id.includes("font")) {
    category = "typography";
    valueType = "fontFamily";
    group = "typography";
  } else if (id.includes("leading") || id.includes("tracking")) {
    category = "typography";
    valueType = /^-?\d+(?:\.\d+)?$/.test(value) ? "number" : "dimension";
    group = "typography";
    if (value.endsWith("em")) unit = "em";
  } else if (id.includes("radius")) {
    category = "radius";
    valueType = "dimension";
    group = "spacing";
    if (value.endsWith("rem")) unit = "rem";
    else if (value.endsWith("px")) unit = "px";
  } else if (id.includes("space") || id.includes("control") || id.includes("gap")) {
    category = "spacing";
    valueType = "dimension";
    group = "spacing";
    if (value.endsWith("rem")) unit = "rem";
    else if (value.endsWith("px")) unit = "px";
  }

  return {
    id,
    label,
    group,
    category,
    valueType,
    themeAlias,
    unit,
  };
}

function blockMatchesRule(block: CssBlockSpan, rule: ScopeSelectorRule): boolean {
  const normalizedRuleSelectors = rule.selectors.map(normalizeSelector);

  if (block.mediaContext) {
    if (isDarkColorSchemeMedia(block.mediaContext)) {
      const hasRootLike = block.selectorsNormalized.some(
        (sel) => sel === ":root" || sel === "html" || sel === ":host"
      );
      if (hasRootLike && rule.scope.theme === "dark" && !rule.scope.locale) {
        return true;
      }
      return normalizedRuleSelectors.some((target) =>
        block.selectorsNormalized.some(
          (sel) => target === normalizeSelector(`${block.mediaContext} ${sel}`)
        )
      );
    }
    return false;
  }

  return normalizedRuleSelectors.some((target) =>
    block.selectorsNormalized.includes(target)
  );
}

export class CssTailwindTokenAdapter implements TokenAdapter {
  readonly id = "css-tailwind-v4";
  readonly name = "CSS Custom Properties & Tailwind v4 @theme Adapter";

  parse(source: string, selectorRules: ScopeSelectorRule[]): ParsedTokenSource {
    const blocks = scanTopLevelCssBlocks(source);
    const themeAliases: Record<string, string> = {};
    const tokensByScope: ScopedTokenSnapshot = {};
    const firstSeenValues = new Map<string, string>();

    for (const block of blocks) {
      const normalizedHeader = normalizeSelector(block.selectorRaw);
      const declarations = scanCustomPropertyDeclarations(
        source,
        block.bodyStart,
        block.bodyEnd
      );

      if (normalizedHeader === "@theme" || normalizedHeader.startsWith("@theme ")) {
        for (const decl of declarations) {
          const varMatch = /^var\(\s*(--[a-z0-9-]+)\s*(?:,[^)]+)?\)$/i.exec(decl.value);
          if (varMatch?.[1]) {
            themeAliases[varMatch[1]] = decl.name;
          }
        }
        continue;
      }

      for (const decl of declarations) {
        if (!firstSeenValues.has(decl.name)) {
          firstSeenValues.set(decl.name, decl.value);
        }
      }

      for (const rule of selectorRules) {
        if (blockMatchesRule(block, rule)) {
          const key = makeScopeKey(rule.scope);
          const existing: TokenMap = tokensByScope[key] ?? {};
          for (const decl of declarations) {
            existing[decl.name] = decl.value;
          }
          tokensByScope[key] = existing;
        }
      }
    }

    const lookupMap: TokenMap = Object.fromEntries(firstSeenValues.entries());
    const discoveredDefinitions: TokenDefinition[] = [];
    for (const [id, value] of firstSeenValues.entries()) {
      const resolvedValue = resolveTokenValue(value, lookupMap);
      discoveredDefinitions.push(
        inferTokenMetadata(id, resolvedValue, themeAliases[id])
      );
    }

    return {
      tokensByScope,
      themeAliases,
      discoveredDefinitions,
    };
  }

  discover(source: string): TokenDefinition[] {
    return this.parse(source, []).discoveredDefinitions;
  }

  serialize(
    source: string,
    updates: ScopedTokenUpdate[],
    selectorRules: ScopeSelectorRule[]
  ): string {
    const blocks = scanTopLevelCssBlocks(source);
    interface TextEdit {
      start: number;
      end: number;
      replacement: string;
    }
    const edits: TextEdit[] = [];
    const appendedBlocks: string[] = [];

    for (const update of updates) {
      const entries = Object.entries(update.tokens);
      if (entries.length === 0) continue;

      const updateKey = makeScopeKey(update.scope);
      const rule = selectorRules.find(
        (candidate) => makeScopeKey(candidate.scope) === updateKey
      );
      if (!rule) continue;

      const matchingBlocks = blocks.filter((block) => blockMatchesRule(block, rule));

      if (matchingBlocks.length === 0) {
        const bodyLines = entries.map(([tokenId, val]) => `  ${tokenId}: ${val};`);
        appendedBlocks.push(
          `\n${rule.primarySelector} {\n${bodyLines.join("\n")}\n}\n`
        );
        continue;
      }

      const declsByBlock = matchingBlocks.map((block) => {
        const decls = scanCustomPropertyDeclarations(
          source,
          block.bodyStart,
          block.bodyEnd
        );
        const byName = new Map<string, CssDeclarationSpan[]>();
        for (const decl of decls) {
          const list = byName.get(decl.name) ?? [];
          list.push(decl);
          byName.set(decl.name, list);
        }
        return { block, byName };
      });

      const toInsert: Array<[string, string]> = [];
      for (const [tokenId, newValue] of entries) {
        let foundInAnyBlock = false;
        for (const { byName } of declsByBlock) {
          const matches = byName.get(tokenId);
          if (matches && matches.length > 0) {
            foundInAnyBlock = true;
            for (const existing of matches) {
              if (existing.value !== newValue) {
                edits.push({
                  start: existing.valueStart,
                  end: existing.valueEnd,
                  replacement: newValue,
                });
              }
            }
          }
        }
        if (!foundInAnyBlock) {
          toInsert.push([tokenId, newValue]);
        }
      }

      if (toInsert.length > 0) {
        const targetBlock = matchingBlocks[matchingBlocks.length - 1]!;
        const prefix = source.slice(targetBlock.bodyStart, targetBlock.bodyEnd);
        const needsLeadingNewline = !prefix.endsWith("\n");
        const insertText = `${needsLeadingNewline ? "\n" : ""}${toInsert
          .map(([tokenId, val]) => `  ${tokenId}: ${val};`)
          .join("\n")}\n`;
        edits.push({
          start: targetBlock.bodyEnd,
          end: targetBlock.bodyEnd,
          replacement: insertText,
        });
      }
    }

    // Apply edits from end to start so earlier indices remain exact
    edits.sort((a, b) => b.start - a.start);
    let result = source;
    for (const edit of edits) {
      result =
        result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
    }

    if (appendedBlocks.length > 0) {
      result = `${result.trimEnd()}\n${appendedBlocks.join("")}`;
    }

    return result;
  }
}

export const cssTailwindAdapter = new CssTailwindTokenAdapter();

