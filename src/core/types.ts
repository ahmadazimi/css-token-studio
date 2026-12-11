export type ThemeMode = "light" | "dark";

export type TextDirection = "ltr" | "rtl";

export type TokenCategory = "color" | "typography" | "spacing" | "radius" | "custom";

export type TokenValueType = "color" | "fontFamily" | "number" | "dimension" | "string";

export interface TokenScope {
  brand: string;
  theme: ThemeMode;
  locale?: string;
}

export type ScopeKey = string;

export function makeScopeKey(scope: TokenScope): ScopeKey {
  return scope.locale
    ? `${scope.brand}::${scope.theme}::${scope.locale}`
    : `${scope.brand}::${scope.theme}`;
}

export function parseScopeKey(key: ScopeKey): TokenScope {
  const parts = key.split("::");
  const brand = parts[0] ?? "default";
  const theme: ThemeMode = parts[1] === "dark" ? "dark" : "light";
  const locale = parts[2];
  return locale ? { brand, theme, locale } : { brand, theme };
}

export interface ContrastPairHint {
  against: string;
  role: "text" | "large-text" | "ui" | "inverse-fill";
  label?: string;
  note?: string;
}

export interface TokenDefinition {
  id: string;
  label: string;
  group: string;
  category: TokenCategory;
  valueType: TokenValueType;
  description?: string;
  themeAlias?: string;
  contrastTargets?: ContrastPairHint[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Whether this token may vary by locale block (e.g., font family or line-height). */
  localeScoped?: boolean;
}

export interface TokenGroupMeta {
  id: string;
  label: string;
  category: TokenCategory;
  description?: string;
}

export type TokenMap = Record<string, string>;

export type ScopedTokenSnapshot = Record<ScopeKey, TokenMap>;

export interface ScopeSelectorRule {
  scope: TokenScope;
  /** One or more CSS selectors matching this scope block in the stylesheet. */
  selectors: string[];
  /** Primary selector used when inserting a new block or matching cleanly. */
  primarySelector: string;
}

export interface ParsedTokenSource {
  tokensByScope: ScopedTokenSnapshot;
  themeAliases: Record<string, string>;
  discoveredDefinitions: TokenDefinition[];
}

export interface ScopedTokenUpdate {
  scope: TokenScope;
  tokens: TokenMap;
}

export interface TokenAdapter {
  readonly id: string;
  readonly name: string;
  parse(source: string, selectorRules: ScopeSelectorRule[]): ParsedTokenSource;
  serialize(
    source: string,
    updates: ScopedTokenUpdate[],
    selectorRules: ScopeSelectorRule[]
  ): string;
  discover(source: string): TokenDefinition[];
}

export interface TypographyScaleRow {
  role: string;
  size: string;
  weight: number;
  lineHeightByLocale?: Record<string, string>;
  trackingByLocale?: Record<string, string>;
  defaultLineHeight: string;
  defaultTracking: string;
}

export interface BrandConfig {
  id: string;
  label: string;
  tagline: string;
  targetId: string;
  targetFileLabel: string;
  defaultTheme: ThemeMode;
  defaultLocale: string;
  supportedThemes: ThemeMode[];
  supportedLocales: string[];
  typographyScale: TypographyScaleRow[];
  selectorRules: ScopeSelectorRule[];
  /** Configured factory defaults per scope key for deterministic Restore Factory Defaults. */
  factoryDefaults: ScopedTokenSnapshot;
}

export interface LocalePreviewConfig {
  code: string;
  label: string;
  dir: TextDirection;
  sampleHeading: string;
  sampleBody: string;
  sampleMeta: string;
  sampleBidiFragment?: string;
  scriptAdvisory?: {
    mutedTokenId: string;
    secondaryTokenId: string;
    minRatioRecommended: number;
    message: string;
  };
}

export interface ContrastRuleConfig {
  id: string;
  label: string;
  foregroundToken: string;
  backgroundToken: string;
  role: "text" | "large-text" | "ui" | "inverse-fill";
  themes?: ThemeMode[];
  advisory?: string;
}

export interface ReviewPresetConfig {
  id: string;
  label: string;
  shortDescription: string;
  focusPrompt: string;
  checklist: string[];
}

export interface OptionalDocSyncConfig {
  id: string;
  label: string;
  fileLabel: string;
  description: string;
}

export interface StudioConfig {
  projectName: string;
  brands: BrandConfig[];
  locales: LocalePreviewConfig[];
  tokenGroups: TokenGroupMeta[];
  tokens: TokenDefinition[];
  contrastRules: ContrastRuleConfig[];
  reviewPresets: ReviewPresetConfig[];
  optionalDocSync?: OptionalDocSyncConfig;
  /** Optional default active brand id. */
  defaultBrandId?: string;
}

export interface TokenDiffEntry {
  tokenId: string;
  label: string;
  group: string;
  category: TokenCategory;
  scopeKey: ScopeKey;
  scope: TokenScope;
  before: string;
  after: string;
}

export type DiffBaselineMode = "disk" | "factory";

export interface PersistenceCapabilities {
  writable: boolean;
  environment: string;
  targets: Array<{
    targetId: string;
    fileLabel: string;
    exists: boolean;
  }>;
  docSyncAvailable: boolean;
  docSyncFileLabel?: string;
}

export interface LoadedTokenState {
  capabilities: PersistenceCapabilities;
  tokensByScope: ScopedTokenSnapshot;
  themeAliases: Record<string, string>;
  discoveredDefinitions: TokenDefinition[];
}

export interface SaveTokenRequest {
  action: "save";
  targetId: string;
  updates: ScopedTokenUpdate[];
  syncDocs?: boolean;
}

export interface SaveTokenResponse {
  ok: true;
  writtenFiles: string[];
  state: LoadedTokenState;
}

export interface ResetTokenRequest {
  action: "reset";
  targetId: string;
  mode: "disk" | "factory";
  defaults?: ScopedTokenUpdate[];
  syncDocs?: boolean;
}

export interface ResetTokenResponse {
  ok: true;
  writtenFiles: string[];
  state: LoadedTokenState;
}

export interface PersistenceTransport {
  load(): Promise<LoadedTokenState>;
  save(request: SaveTokenRequest): Promise<SaveTokenResponse>;
  reset(request: ResetTokenRequest): Promise<ResetTokenResponse>;
}

/**
 * Helper to create a clean StudioConfig with strict typing in consumer apps.
 */
export function defineStudioConfig(config: StudioConfig): StudioConfig {
  return config;
}
