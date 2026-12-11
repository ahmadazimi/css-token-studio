import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { autoDetectThemeSelectors, getTokenAdapter } from "../adapters";
import type { ResolvedTokenStudioConfig, TokenStudioConfig } from "../core/config";
import { hasRtlLocale, resolveLocaleEntries } from "../core/locale";
import { deriveContrastRulesFromRoles } from "../core/role-inference";
import type {
  ContrastRuleConfig,
  ReviewPresetConfig,
  ScopeSelectorRule,
} from "../core/types";

const CONFIG_FILENAMES = [
  "token-studio.config.ts",
  "token-studio.config.mts",
  "token-studio.config.js",
  "token-studio.config.mjs",
  "token-studio.config.json",
];

const ZERO_CONFIG_ENTRY_CANDIDATES = [
  "src/app/globals.css",
  "src/index.css",
  "src/styles/globals.css",
  "src/styles/tokens.css",
  "globals.css",
  "tokens.css",
  "tokens.json",
];

export function discoverConfigFile(cwd: string): string | null {
  for (const filename of CONFIG_FILENAMES) {
    const candidate = path.resolve(cwd, filename);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function discoverZeroConfigEntry(cwd: string): string | null {
  for (const rel of ZERO_CONFIG_ENTRY_CANDIDATES) {
    const candidate = path.resolve(cwd, rel);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function buildDefaultReviewPresets(includeRtl: boolean): ReviewPresetConfig[] {
  const presets: ReviewPresetConfig[] = [
    {
      id: "brand-hierarchy",
      label: "Brand & Visual Hierarchy Critique",
      shortDescription: "Evaluate surface elevation, primary/accent balance, and visual calm.",
      focusPrompt:
        "Critique surface layering, primary/accent restraint, border subtlety, and overall visual hierarchy.",
      checklist: [
        "Verify canvas, elevated surface, and subtle surface have clear tonal separation.",
        "Ensure primary and accent colors feel cohesive without competing for attention.",
        "Check that borders and focus rings provide crisp affordance without visual noise.",
      ],
    },
    {
      id: "wcag-contrast",
      label: "WCAG 2.1 Contrast & Accessibility Audit",
      shortDescription: "Audit text (4.5:1), large text (3:1), and UI control contrast (3:1).",
      focusPrompt:
        "Audit every foreground/background pair for WCAG 2.1 AA compliance across light and dark themes.",
      checklist: [
        "Ensure primary and secondary ink achieve >= 4.5:1 on canvas and elevated surfaces.",
        "Verify inverse ink on solid primary/accent fills achieves >= 4.5:1 in both themes.",
        "Check muted text and UI borders meet >= 3.0:1 (or 4.5:1 where small body text is used).",
      ],
    },
  ];

  if (includeRtl) {
    presets.push({
      id: "rtl-bidi-typography",
      label: "RTL Script & BiDi Typography Audit",
      shortDescription: "Verify Persian/Arabic legibility, line-height, and BiDi isolation.",
      focusPrompt:
        "Audit RTL script readability (generous line-height, letter-spacing: 0, muted ink contrast for diacritics/dots) and BiDi isolation.",
      checklist: [
        "Ensure muted ink maintains strong contrast for small Arabic/Persian diacritics and dots.",
        "Verify RTL typography uses zero letter-spacing and comfortable line-height (>= 1.65).",
        "Confirm embedded LTR fragments (URLs, phone numbers, coordinates) render cleanly with BiDi isolation.",
      ],
    });
  }

  return presets;
}

export function buildSelectorRules(
  resolved: Pick<ResolvedTokenStudioConfig, "source" | "locales">
): ScopeSelectorRule[] {
  const rules: ScopeSelectorRule[] = [
    {
      scope: { brand: "default", theme: "light" },
      selectors: resolved.source.themes.light,
      primarySelector: resolved.source.themes.light[0] ?? ":root",
    },
    {
      scope: { brand: "default", theme: "dark" },
      selectors: resolved.source.themes.dark,
      primarySelector: resolved.source.themes.dark[0] ?? ".dark",
    },
  ];

  for (const locale of resolved.locales) {
    if (locale.selectors.length > 0) {
      rules.push({
        scope: { brand: "default", theme: "light", locale: locale.code },
        selectors: locale.selectors,
        primarySelector: locale.selectors[0] ?? `:lang(${locale.code})`,
      });
    }
  }

  return rules;
}

export async function loadStudioConfig(options: {
  cwd: string;
  configPath?: string;
  entryPath?: string;
}): Promise<ResolvedTokenStudioConfig> {
  const { cwd, configPath, entryPath } = options;

  let resolvedConfigPath: string | undefined;
  let rawConfig: TokenStudioConfig;
  let projectRoot = cwd;

  if (configPath) {
    resolvedConfigPath = path.resolve(cwd, configPath);
    if (!existsSync(resolvedConfigPath)) {
      throw new Error(`Config file not found: ${resolvedConfigPath}`);
    }
    projectRoot = path.dirname(resolvedConfigPath);
    rawConfig = await importConfigFile(resolvedConfigPath);
  } else if (entryPath) {
    const absEntry = path.resolve(cwd, entryPath);
    if (!existsSync(absEntry)) {
      throw new Error(`Token entry file not found: ${absEntry}`);
    }
    rawConfig = {
      name: path.basename(cwd) || "Design System",
      source: {
        file: path.relative(cwd, absEntry) || entryPath,
      },
    };
  } else {
    const discoveredConfig = discoverConfigFile(cwd);
    if (discoveredConfig) {
      resolvedConfigPath = discoveredConfig;
      projectRoot = path.dirname(discoveredConfig);
      rawConfig = await importConfigFile(discoveredConfig);
    } else {
      const discoveredEntry = discoverZeroConfigEntry(cwd);
      if (!discoveredEntry) {
        throw new Error(
          `No token-studio.config.* or token file found in ${cwd}. Run "npx css-token-studio init <path-to-css>" or pass a file path.`
        );
      }
      rawConfig = {
        name: path.basename(cwd) || "Design System",
        source: {
          file: path.relative(cwd, discoveredEntry),
        },
      };
    }
  }

  const absFile = path.resolve(projectRoot, rawConfig.source.file);
  if (!existsSync(absFile)) {
    throw new Error(`Configured token source file does not exist: ${absFile}`);
  }

  const format =
    rawConfig.source.format ??
    (absFile.endsWith(".json") ? "dtcg-json" : "tailwind-v4");

  const fileContent = readFileSync(absFile, "utf8");
  const detectedThemes =
    format === "dtcg-json"
      ? { light: [":root"], dark: [".dark"] }
      : autoDetectThemeSelectors(fileContent);

  const lightSelectors = rawConfig.source.themes?.light
    ? Array.isArray(rawConfig.source.themes.light)
      ? rawConfig.source.themes.light
      : [rawConfig.source.themes.light]
    : detectedThemes.light;

  const darkSelectors = rawConfig.source.themes?.dark
    ? Array.isArray(rawConfig.source.themes.dark)
      ? rawConfig.source.themes.dark
      : [rawConfig.source.themes.dark]
    : detectedThemes.dark;

  const locales = resolveLocaleEntries(rawConfig.locales);
  const roles = rawConfig.roles ?? {};

  const derivedRules = deriveContrastRulesFromRoles(roles);
  const customRules = rawConfig.contrastRules ?? [];
  const mergedRulesMap = new Map<string, ContrastRuleConfig>();
  for (const r of derivedRules) mergedRulesMap.set(r.id, r);
  for (const r of customRules) mergedRulesMap.set(r.id, r);

  const defaultPresets = buildDefaultReviewPresets(hasRtlLocale(locales));
  const customPresets = rawConfig.aiReview?.presets ?? [];
  const mergedPresetsMap = new Map<string, ReviewPresetConfig>();
  for (const p of defaultPresets) mergedPresetsMap.set(p.id, p);
  for (const p of customPresets) mergedPresetsMap.set(p.id, p);

  const docSync = rawConfig.docSync
    ? {
        file: rawConfig.docSync.file,
        absFile: path.resolve(projectRoot, rawConfig.docSync.file),
        label: rawConfig.docSync.label ?? rawConfig.docSync.file,
      }
    : undefined;

  // Trigger a quick parse check to validate the source file with its configured adapter
  getTokenAdapter(format).discover(fileContent);

  return {
    name: rawConfig.name,
    configPath: resolvedConfigPath,
    projectRoot,
    source: {
      file: rawConfig.source.file,
      absFile,
      format,
      themes: {
        light: lightSelectors,
        dark: darkSelectors,
      },
    },
    locales,
    roles,
    groups: rawConfig.groups ?? {},
    contrastRules: Array.from(mergedRulesMap.values()),
    preview: {
      fonts: rawConfig.preview?.fonts ?? [],
      url: rawConfig.preview?.url,
      specimens: rawConfig.preview?.specimens ?? [],
    },
    aiReview: {
      presets: Array.from(mergedPresetsMap.values()),
    },
    docSync,
  };
}

function resolveSelfPackageAliases(): Record<string, string> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const distIndex = path.resolve(currentDir, "index.js");
  if (existsSync(distIndex)) {
    return {
      "css-token-studio": distIndex,
      "css-token-studio/core": path.resolve(currentDir, "core/index.js"),
      "css-token-studio/adapters": path.resolve(currentDir, "adapters/index.js"),
      "css-token-studio/server": path.resolve(currentDir, "server/index.js"),
    };
  }
  const srcIndex = path.resolve(currentDir, "../index.ts");
  if (existsSync(srcIndex)) {
    return {
      "css-token-studio": srcIndex,
      "css-token-studio/core": path.resolve(currentDir, "../core/index.ts"),
      "css-token-studio/adapters": path.resolve(currentDir, "../adapters/index.ts"),
      "css-token-studio/server": path.resolve(currentDir, "../server/index.ts"),
    };
  }
  return {};
}

async function importConfigFile(absPath: string): Promise<TokenStudioConfig> {
  if (absPath.endsWith(".json")) {
    const raw = JSON.parse(readFileSync(absPath, "utf8")) as TokenStudioConfig;
    return raw;
  }

  const jiti = createJiti(import.meta.url, {
    interopDefault: true,
    alias: resolveSelfPackageAliases(),
  });
  const mod = (await jiti.import(absPath)) as
    | TokenStudioConfig
    | { default?: TokenStudioConfig };
  const config =
    mod && typeof mod === "object" && "default" in mod && mod.default
      ? mod.default
      : (mod as TokenStudioConfig);

  if (!config || !config.source?.file) {
    throw new Error(`Invalid Token Studio config in ${absPath}: missing source.file`);
  }
  return config;
}
