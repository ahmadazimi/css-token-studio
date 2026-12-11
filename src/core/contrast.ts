import { resolveTokenValue } from "./alias";
import {
  computeWcagContrast,
  computeWcagLuminance,
  isValidCssColor,
  parseColorInfo,
} from "./color";
import type { SemanticRoles } from "./config";
import type {
  ContrastRuleConfig,
  LocalePreviewConfig,
  ThemeMode,
  TokenMap,
} from "./types";

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type WcagGrade = "AAA" | "AA" | "AA Large" | "AA UI" | "Fail";

export interface ContrastEvaluation {
  id: string;
  label: string;
  foregroundToken: string;
  backgroundToken: string;
  foregroundHex: string;
  backgroundHex: string;
  role: ContrastRuleConfig["role"];
  ratio: number;
  ratioLabel: string;
  grade: WcagGrade;
  passes: boolean;
  warning?: string;
}

export interface ScriptWarning {
  id: string;
  severity: "warning" | "info";
  title: string;
  message: string;
}

export interface ContrastAuditReport {
  evaluations: ContrastEvaluation[];
  warnings: ScriptWarning[];
  passCount: number;
  failCount: number;
}

const HEX_3_RE = /^#([0-9a-fA-F]{3})$/;
const HEX_6_RE = /^#([0-9a-fA-F]{6})$/;

export function normalizeHex(input: string): string | null {
  const trimmed = input.trim();
  const shortMatch = HEX_3_RE.exec(trimmed);
  if (shortMatch?.[1]) {
    const [r, g, b] = shortMatch[1].split("");
    if (r && g && b) {
      return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
    }
  }
  const fullMatch = HEX_6_RE.exec(trimmed);
  if (fullMatch?.[1]) {
    return `#${fullMatch[1]}`.toUpperCase();
  }
  const info = parseColorInfo(trimmed);
  return info ? info.hex : null;
}

export function isValidHexColor(input: string): boolean {
  const trimmed = input.trim();
  return HEX_3_RE.test(trimmed) || HEX_6_RE.test(trimmed);
}

export function isValidColorValue(input: string): boolean {
  return isValidCssColor(input);
}

export function parseColorToRgb(input: string): RgbColor | null {
  const info = parseColorInfo(input);
  return info ? info.rgb : null;
}

export function relativeLuminance(rgb: RgbColor): number {
  const hex = `#${[rgb.r, rgb.g, rgb.b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
    .join("")}`;
  return computeWcagLuminance(hex) ?? 0;
}

export function computeContrastRatio(foreground: string, background: string): number | null {
  return computeWcagContrast(foreground, background);
}

export function formatContrastRatio(ratio: number): string {
  return `${ratio.toFixed(2)}:1`;
}

export function gradeContrastRatio(
  ratio: number,
  role: ContrastRuleConfig["role"]
): { grade: WcagGrade; passes: boolean } {
  if (role === "ui") {
    return ratio >= 3.0
      ? { grade: "AA UI", passes: true }
      : { grade: "Fail", passes: false };
  }
  if (role === "large-text") {
    if (ratio >= 4.5) return { grade: "AAA", passes: true };
    if (ratio >= 3.0) return { grade: "AA Large", passes: true };
    return { grade: "Fail", passes: false };
  }
  if (ratio >= 7.0) return { grade: "AAA", passes: true };
  if (ratio >= 4.5) return { grade: "AA", passes: true };
  if (ratio >= 3.0) return { grade: "AA Large", passes: false };
  return { grade: "Fail", passes: false };
}

export function evaluateContrastAudit(params: {
  tokens: TokenMap;
  rules: ContrastRuleConfig[];
  theme: ThemeMode;
  localeConfig?: LocalePreviewConfig;
  roles?: Partial<SemanticRoles>;
}): ContrastAuditReport {
  const { tokens, rules, theme, localeConfig, roles } = params;
  const evaluations: ContrastEvaluation[] = [];
  const warnings: ScriptWarning[] = [];

  for (const rule of rules) {
    if (rule.themes && !rule.themes.includes(theme)) {
      continue;
    }
    const fgRaw = rule.foregroundToken.startsWith("#")
      ? rule.foregroundToken
      : tokens[rule.foregroundToken];
    const bgRaw = rule.backgroundToken.startsWith("#")
      ? rule.backgroundToken
      : tokens[rule.backgroundToken];

    if (!fgRaw || !bgRaw) {
      continue;
    }

    const fgValue = resolveTokenValue(fgRaw, tokens);
    const bgValue = resolveTokenValue(bgRaw, tokens);

    const ratio = computeContrastRatio(fgValue, bgValue);
    if (ratio === null) {
      continue;
    }

    const { grade, passes } = gradeContrastRatio(ratio, rule.role);
    const warning = !passes
      ? `${rule.label} (${formatContrastRatio(ratio)}) falls below WCAG ${
          rule.role === "ui" ? "3.0:1 UI AA" : "4.5:1 AA"
        } threshold.${rule.advisory ? ` ${rule.advisory}` : ""}`
      : undefined;

    evaluations.push({
      id: rule.id,
      label: rule.label,
      foregroundToken: rule.foregroundToken,
      backgroundToken: rule.backgroundToken,
      foregroundHex: normalizeHex(fgValue) ?? fgValue,
      backgroundHex: normalizeHex(bgValue) ?? bgValue,
      role: rule.role,
      ratio,
      ratioLabel: formatContrastRatio(ratio),
      grade,
      passes,
      warning,
    });
  }

  const canvasTokenId = roles?.canvas ?? "--ds-surface-canvas";
  const primaryTokenId = roles?.primary ?? "--ds-brand-primary";
  const accentTokenId = roles?.accent ?? "--ds-brand-accent";
  const inverseTokenId = roles?.inkInverse ?? "--ds-ink-inverse";

  // Script-specific advisory (e.g., Persian small muted text legibility)
  if (localeConfig?.scriptAdvisory) {
    const advisory = localeConfig.scriptAdvisory;
    const mutedRaw = tokens[advisory.mutedTokenId];
    const canvasRaw = tokens[canvasTokenId];
    if (mutedRaw && canvasRaw) {
      const ratio = computeContrastRatio(
        resolveTokenValue(mutedRaw, tokens),
        resolveTokenValue(canvasRaw, tokens)
      );
      if (ratio !== null && ratio < advisory.minRatioRecommended) {
        warnings.push({
          id: `script-advisory-${localeConfig.code}`,
          severity: "warning",
          title: `${localeConfig.label} script legibility advisory`,
          message: `${advisory.message} Current ${advisory.mutedTokenId} on canvas is ${formatContrastRatio(ratio)}.`,
        });
      }
    }
  }

  // Dark-mode solid-fill white-text contrast trap detection
  if (theme === "dark") {
    const primaryRaw = tokens[primaryTokenId];
    const accentRaw = tokens[accentTokenId];
    const inverseRaw = tokens[inverseTokenId];
    const primary = primaryRaw ? resolveTokenValue(primaryRaw, tokens) : undefined;
    const accent = accentRaw ? resolveTokenValue(accentRaw, tokens) : undefined;
    const inverse = inverseRaw ? resolveTokenValue(inverseRaw, tokens) : undefined;

    if (primary && inverse) {
      const whiteRatio = computeContrastRatio("#FFFFFF", primary);
      const inverseRatio = computeContrastRatio(inverse, primary);
      if (
        whiteRatio !== null &&
        whiteRatio < 4.5 &&
        inverseRatio !== null &&
        inverseRatio >= 4.5
      ) {
        warnings.push({
          id: "dark-mode-primary-inverse-trap",
          severity: "info",
          title: "Dark-mode primary fill requires inverse ink",
          message: `Solid ${primary} fails with #FFFFFF (${formatContrastRatio(whiteRatio)}) — pair solid fills with ${inverseTokenId} (${inverse}, ${formatContrastRatio(inverseRatio)}).`,
        });
      }
    }
    if (accent && inverse) {
      const whiteRatio = computeContrastRatio("#FFFFFF", accent);
      const inverseRatio = computeContrastRatio(inverse, accent);
      if (
        whiteRatio !== null &&
        whiteRatio < 4.5 &&
        inverseRatio !== null &&
        inverseRatio >= 4.5
      ) {
        warnings.push({
          id: "dark-mode-accent-inverse-trap",
          severity: "info",
          title: "Dark-mode accent fill requires inverse ink",
          message: `Solid ${accent} fails with #FFFFFF (${formatContrastRatio(whiteRatio)}) — pair solid fills with ${inverseTokenId} (${inverse}, ${formatContrastRatio(inverseRatio)}).`,
        });
      }
    }
  }

  const passCount = evaluations.filter((item) => item.passes).length;
  const failCount = evaluations.length - passCount;

  return {
    evaluations,
    warnings,
    passCount,
    failCount,
  };
}
