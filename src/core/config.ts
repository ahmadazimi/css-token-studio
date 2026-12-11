import type { LocaleEntry, ResolvedLocale } from "./locale";
import type { ContrastRuleConfig, ReviewPresetConfig, ThemeMode } from "./types";

export interface SemanticRoles {
  canvas: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  borderStrong: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  inkInverse: string;
  primary: string;
  primaryHover: string;
  primarySoft: string;
  accent: string;
  accentSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  error: string;
  errorSoft: string;
  info: string;
  infoSoft: string;
  fontSans: string;
  fontMono: string;
  radiusSurface: string;
  radiusControl: string;
}

export interface CustomSpecimenConfig {
  id: string;
  title: string;
  description?: string;
  html: string;
  css?: string;
}

export interface TokenGroupOverride {
  label: string;
  match: RegExp | string[];
}

export interface TokenStudioConfig {
  /** Human-readable name of this design system (shown in Studio header). */
  name: string;

  /** Primary token source file (Single Source of Truth). */
  source: {
    file: string;
    format?: "tailwind-v4" | "css" | "dtcg-json";
    themes?: {
      light?: string | string[];
      dark?: string | string[];
    };
  };

  /**
   * Supported locales for preview & typography/script rules.
   * Defaults to ["en"] (LTR-only; all RTL UI stays hidden).
   */
  locales?: Array<string | LocaleEntry>;

  /**
   * Semantic role mapping used by built-in preview specimens & default WCAG rules.
   * Can be auto-generated via `npx css-token-studio init` or `--infer-roles` and freely edited.
   */
  roles?: Partial<SemanticRoles>;

  /** Optional token grouping overrides or custom labels (auto-grouped by default). */
  groups?: Record<string, TokenGroupOverride>;

  /** Optional additional WCAG contrast pairs (merged with auto-derived role pairs). */
  contrastRules?: ContrastRuleConfig[];

  /** Optional preview customization (standard specimens work with zero config). */
  preview?: {
    /** External CSS/Google Fonts URLs loaded inside the isolated preview iframe. */
    fonts?: string[];
    /** Optional running dev server URL for Live App side-by-side preview. */
    url?: string;
    /** Optional developer-supplied custom HTML/CSS specimens using `var(--...)`. */
    specimens?: CustomSpecimenConfig[];
  };

  /** Optional custom AI Review presets (merged with context-aware defaults). */
  aiReview?: {
    presets?: ReviewPresetConfig[];
  };

  /** Optional opt-in Markdown documentation sync (e.g., docs/DESIGN_SYSTEM.md). */
  docSync?: {
    file: string;
    label?: string;
  };
}

export interface ResolvedTokenStudioConfig {
  name: string;
  configPath?: string;
  projectRoot: string;
  source: {
    file: string;
    absFile: string;
    format: "tailwind-v4" | "css" | "dtcg-json";
    themes: Record<ThemeMode, string[]>;
  };
  locales: ResolvedLocale[];
  roles: Partial<SemanticRoles>;
  groups: Record<string, TokenGroupOverride>;
  contrastRules: ContrastRuleConfig[];
  preview: {
    fonts: string[];
    url?: string;
    specimens: CustomSpecimenConfig[];
  };
  aiReview: {
    presets: ReviewPresetConfig[];
  };
  docSync?: {
    file: string;
    absFile: string;
    label: string;
  };
}

/**
 * Helper to define a typed CSS Token Studio configuration.
 */
export function defineConfig(config: TokenStudioConfig): TokenStudioConfig {
  return config;
}
