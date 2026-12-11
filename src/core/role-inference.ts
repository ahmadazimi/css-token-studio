import { resolveTokenValue } from "./alias";
import { computeWcagContrast, computeWcagLuminance } from "./color";
import type { SemanticRoles } from "./config";
import type { ContrastRuleConfig, TokenDefinition, TokenMap } from "./types";

export type InferenceConfidence = "high" | "medium" | "low";

export interface InferredRoleMeta {
  role: keyof SemanticRoles;
  tokenId: string;
  confidence: InferenceConfidence;
  reason: string;
  preserved?: boolean;
}

export interface RoleInferenceResult {
  roles: Partial<SemanticRoles>;
  metadata: Record<string, InferredRoleMeta>;
  unmappedRoles: Array<keyof SemanticRoles>;
}

interface RolePatternRule {
  role: keyof SemanticRoles;
  expectedType: "color" | "fontFamily" | "dimension";
  positive: RegExp[];
  negative?: RegExp[];
  verify?: (tokenId: string, lightVal: string, darkVal?: string, canvasLight?: string) => number;
}

const ROLE_RULES: RolePatternRule[] = [
  {
    role: "canvas",
    expectedType: "color",
    positive: [/canvas/, /background/, /\bbg\b/, /\bpage\b/, /surface-base/, /surface-canvas/],
    negative: [/subtle/, /elevated/, /card/, /soft/, /inverse/],
    verify: (_id, lightVal, darkVal) => {
      let bonus = 0;
      const lum = computeWcagLuminance(lightVal);
      if (lum !== null && lum > 0.7) bonus += 25;
      if (darkVal) {
        const dLum = computeWcagLuminance(darkVal);
        if (dLum !== null && dLum < 0.2) bonus += 15;
      }
      return bonus;
    },
  },
  {
    role: "surface",
    expectedType: "color",
    positive: [/surface-elevated/, /elevated/, /\bcard\b/, /\bpanel\b/, /\bsurface\b/, /surface-1/],
    negative: [/canvas/, /subtle/, /soft/, /inverse/],
    verify: (_id, lightVal) => {
      const lum = computeWcagLuminance(lightVal);
      return lum !== null && lum > 0.6 ? 15 : 0;
    },
  },
  {
    role: "surfaceSubtle",
    expectedType: "color",
    positive: [/surface-subtle/, /bg-subtle/, /surface-2/, /muted-bg/, /surface-muted/],
    verify: (_id, lightVal) => {
      const lum = computeWcagLuminance(lightVal);
      return lum !== null && lum > 0.55 ? 10 : 0;
    },
  },
  {
    role: "border",
    expectedType: "color",
    positive: [/border-subtle/, /border-default/, /divider/, /\bborder\b/, /\boutline\b/],
    negative: [/strong/, /focus/, /error/, /warning/],
  },
  {
    role: "borderStrong",
    expectedType: "color",
    positive: [/border-strong/, /border-emphasis/, /outline-strong/],
  },
  {
    role: "ink",
    expectedType: "color",
    positive: [/ink-primary/, /text-primary/, /foreground/, /\bink\b/, /text-default/],
    negative: [/secondary/, /muted/, /subtle/, /inverse/, /soft/],
    verify: (_id, lightVal, _darkVal, canvasLight) => {
      if (!canvasLight) return 0;
      const ratio = computeWcagContrast(lightVal, canvasLight);
      return ratio !== null && ratio >= 7 ? 30 : ratio !== null && ratio >= 4.5 ? 20 : -20;
    },
  },
  {
    role: "inkSecondary",
    expectedType: "color",
    positive: [/ink-secondary/, /text-secondary/, /fg-secondary/],
    verify: (_id, lightVal, _darkVal, canvasLight) => {
      if (!canvasLight) return 0;
      const ratio = computeWcagContrast(lightVal, canvasLight);
      return ratio !== null && ratio >= 4.5 ? 20 : 0;
    },
  },
  {
    role: "inkMuted",
    expectedType: "color",
    positive: [/ink-muted/, /text-muted/, /muted-foreground/, /caption/, /subtle-text/],
    negative: [/bg/, /surface/],
  },
  {
    role: "inkInverse",
    expectedType: "color",
    positive: [/ink-inverse/, /on-primary/, /text-inverse/, /primary-foreground/],
  },
  {
    role: "primary",
    expectedType: "color",
    positive: [/brand-primary/, /\bprimary\b/, /color-primary/],
    negative: [/hover/, /soft/, /tint/, /foreground/, /ink/, /text/],
  },
  {
    role: "primaryHover",
    expectedType: "color",
    positive: [/primary-hover/, /brand-primary-hover/, /primary-active/],
  },
  {
    role: "primarySoft",
    expectedType: "color",
    positive: [/primary-soft/, /brand-primary-soft/, /primary-tint/],
    verify: (_id, lightVal) => {
      const lum = computeWcagLuminance(lightVal);
      return lum !== null && lum > 0.65 ? 15 : 0;
    },
  },
  {
    role: "accent",
    expectedType: "color",
    positive: [/brand-accent/, /\baccent\b/],
    negative: [/soft/, /tint/, /foreground/],
  },
  {
    role: "accentSoft",
    expectedType: "color",
    positive: [/accent-soft/, /brand-accent-soft/, /accent-tint/],
  },
  {
    role: "success",
    expectedType: "color",
    positive: [/status-success/, /\bsuccess\b/, /positive/, /open-now/],
    negative: [/soft/, /bg/, /tint/],
  },
  {
    role: "successSoft",
    expectedType: "color",
    positive: [/success-soft/, /success-bg/, /success-tint/],
  },
  {
    role: "warning",
    expectedType: "color",
    positive: [/status-warning/, /\bwarning\b/, /caution/],
    negative: [/soft/, /bg/, /tint/],
  },
  {
    role: "warningSoft",
    expectedType: "color",
    positive: [/warning-soft/, /warning-bg/, /warning-tint/],
  },
  {
    role: "error",
    expectedType: "color",
    positive: [/status-error/, /\berror\b/, /danger/, /destructive/],
    negative: [/soft/, /bg/, /tint/],
  },
  {
    role: "errorSoft",
    expectedType: "color",
    positive: [/error-soft/, /danger-soft/, /destructive-soft/, /error-bg/],
  },
  {
    role: "info",
    expectedType: "color",
    positive: [/status-info/, /\binfo\b/],
    negative: [/soft/, /bg/, /tint/],
  },
  {
    role: "infoSoft",
    expectedType: "color",
    positive: [/info-soft/, /info-bg/, /info-tint/],
  },
  {
    role: "fontSans",
    expectedType: "fontFamily",
    positive: [/font-sans/, /font-body/, /font-ui/, /font-display/],
    negative: [/mono/, /code/],
  },
  {
    role: "fontMono",
    expectedType: "fontFamily",
    positive: [/font-mono/, /font-code/],
  },
  {
    role: "radiusSurface",
    expectedType: "dimension",
    positive: [/radius-surface/, /radius-card/, /radius-lg/, /radius-xl/],
  },
  {
    role: "radiusControl",
    expectedType: "dimension",
    positive: [/radius-control/, /radius-btn/, /radius-button/, /radius-md/, /radius-sm/],
  },
];

function scoreNameMatch(tokenId: string, rule: RolePatternRule): number {
  const normalized = tokenId.toLowerCase().replace(/^--/, "");
  let score = 0;

  for (let i = 0; i < rule.positive.length; i += 1) {
    const re = rule.positive[i]!;
    if (re.test(normalized)) {
      // Earlier patterns in the list are more specific
      score += 50 - i * 6;
      break;
    }
  }

  if (score === 0) return 0;

  if (rule.negative) {
    for (const neg of rule.negative) {
      if (neg.test(normalized)) {
        score -= 40;
      }
    }
  }

  return score;
}

export function inferSemanticRoles(params: {
  definitions: TokenDefinition[];
  lightTokens: TokenMap;
  darkTokens?: TokenMap;
  existingRoles?: Partial<SemanticRoles>;
  force?: boolean;
}): RoleInferenceResult {
  const { definitions, lightTokens, darkTokens, existingRoles, force = false } = params;
  const roles: Partial<SemanticRoles> = {};
  const metadata: Record<string, InferredRoleMeta> = {};
  const unmappedRoles: Array<keyof SemanticRoles> = [];
  const usedTokens = new Set<string>();

  // Preserve manually locked/existing roles unless --force
  if (existingRoles && !force) {
    for (const [roleKey, tokenId] of Object.entries(existingRoles)) {
      if (tokenId) {
        const key = roleKey as keyof SemanticRoles;
        roles[key] = tokenId;
        usedTokens.add(tokenId);
        metadata[key] = {
          role: key,
          tokenId,
          confidence: "high",
          reason: "Preserved from existing configuration",
          preserved: true,
        };
      }
    }
  }

  // Resolve canvas first so ink verification can check contrast against it
  const canvasRule = ROLE_RULES[0]!;
  const orderedRules = [
    canvasRule,
    ...ROLE_RULES.slice(1),
  ];

  for (const rule of orderedRules) {
    if (roles[rule.role]) {
      continue;
    }

    let bestToken: string | null = null;
    let bestScore = 0;

    for (const def of definitions) {
      if (usedTokens.has(def.id)) continue;
      if (rule.expectedType === "color" && def.valueType !== "color") continue;
      if (rule.expectedType === "fontFamily" && def.valueType !== "fontFamily") continue;
      if (rule.expectedType === "dimension" && def.valueType !== "dimension") continue;

      let score = scoreNameMatch(def.id, rule);
      if (score <= 0) continue;

      const rawLightVal = lightTokens[def.id];
      const lightVal = rawLightVal
        ? resolveTokenValue(rawLightVal, lightTokens)
        : undefined;
      const rawDarkVal = darkTokens?.[def.id];
      const darkVal = rawDarkVal
        ? resolveTokenValue(rawDarkVal, { ...lightTokens, ...darkTokens })
        : undefined;
      const canvasToken = roles.canvas;
      const rawCanvasLight = canvasToken ? lightTokens[canvasToken] : undefined;
      const canvasLight = rawCanvasLight
        ? resolveTokenValue(rawCanvasLight, lightTokens)
        : undefined;

      if (rule.verify && lightVal) {
        score += rule.verify(def.id, lightVal, darkVal, canvasLight);
      }

      if (score > bestScore) {
        bestScore = score;
        bestToken = def.id;
      }
    }

    if (bestToken && bestScore >= 25) {
      roles[rule.role] = bestToken;
      usedTokens.add(bestToken);
      const confidence: InferenceConfidence =
        bestScore >= 60 ? "high" : bestScore >= 40 ? "medium" : "low";
      metadata[rule.role] = {
        role: rule.role,
        tokenId: bestToken,
        confidence,
        reason: `Matched name pattern${rule.verify ? " + luminance/contrast check" : ""} (score ${bestScore})`,
      };
    } else {
      unmappedRoles.push(rule.role);
    }
  }

  return { roles, metadata, unmappedRoles };
}

export function deriveContrastRulesFromRoles(
  roles: Partial<SemanticRoles>
): ContrastRuleConfig[] {
  const rules: ContrastRuleConfig[] = [];
  const add = (
    id: string,
    label: string,
    fg: string | undefined,
    bg: string | undefined,
    role: ContrastRuleConfig["role"]
  ) => {
    if (fg && bg) {
      rules.push({
        id,
        label,
        foregroundToken: fg,
        backgroundToken: bg,
        role,
      });
    }
  };

  add("role-ink-on-canvas", "Primary Ink on Canvas", roles.ink, roles.canvas, "text");
  add("role-ink-on-surface", "Primary Ink on Surface", roles.ink, roles.surface, "text");
  add("role-secondary-on-surface", "Secondary Ink on Surface", roles.inkSecondary, roles.surface, "text");
  add("role-muted-on-canvas", "Muted Ink on Canvas", roles.inkMuted, roles.canvas, "text");
  add("role-inverse-on-primary", "Inverse Ink on Primary", roles.inkInverse, roles.primary, "text");
  add("role-inverse-on-accent", "Inverse Ink on Accent", roles.inkInverse, roles.accent, "text");
  add("role-border-on-surface", "Border on Surface", roles.borderStrong ?? roles.border, roles.surface, "ui");
  add("role-success-on-soft", "Success on Soft", roles.success, roles.successSoft ?? roles.surface, "text");
  add("role-warning-on-soft", "Warning on Soft", roles.warning, roles.warningSoft ?? roles.surface, "text");
  add("role-error-on-soft", "Error on Soft", roles.error, roles.errorSoft ?? roles.surface, "text");

  return rules;
}
