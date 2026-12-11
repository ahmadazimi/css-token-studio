import type { CustomSpecimenConfig, SemanticRoles } from "../core/config";
import type { ContrastAuditReport } from "../core/contrast";
import type { ResolvedLocale } from "../core/locale";
import type {
  ContrastRuleConfig,
  ReviewPresetConfig,
  ScopedTokenSnapshot,
  TokenDefinition,
} from "../core/types";

export interface StudioStateResponse {
  name: string;
  sourceFile: string;
  format: "tailwind-v4" | "css" | "dtcg-json";
  hasConfigFile: boolean;
  locales: ResolvedLocale[];
  hasRtl: boolean;
  roles: Partial<SemanticRoles>;
  groups: Record<string, { label: string }>;
  contrastRules: ContrastRuleConfig[];
  preview: {
    fonts: string[];
    url?: string;
    specimens: CustomSpecimenConfig[];
  };
  aiReview: {
    presets: ReviewPresetConfig[];
  };
  docSyncAvailable: boolean;
  docSyncLabel?: string;
  tokensByScope: ScopedTokenSnapshot;
  initialSnapshot: ScopedTokenSnapshot;
  themeAliases: Record<string, string>;
  definitions: TokenDefinition[];
  contrastAudit: {
    light: ContrastAuditReport;
    dark: ContrastAuditReport;
  };
}
