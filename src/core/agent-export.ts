import type { ContrastAuditReport } from "./contrast";
import type {
  BrandConfig,
  DiffBaselineMode,
  LocalePreviewConfig,
  ReviewPresetConfig,
  ThemeMode,
  TokenDefinition,
  TokenDiffEntry,
  TokenMap,
} from "./types";

export type AgentExportMode = "diff" | "full";

export interface AgentReviewBundleParams {
  projectName: string;
  brand: BrandConfig;
  theme: ThemeMode;
  locale: LocalePreviewConfig;
  preset: ReviewPresetConfig;
  exportMode: AgentExportMode;
  baselineMode: DiffBaselineMode;
  effectiveTokens: TokenMap;
  diffs: TokenDiffEntry[];
  definitions: TokenDefinition[];
  contrastAudit: ContrastAuditReport;
  includeContrastAudit?: boolean;
  generatedAtIso?: string;
}

export interface AgentReviewBundleResult {
  markdown: string;
  estimatedTokens: number;
  changedCount: number;
  totalCount: number;
}

export function buildAgentReviewBundle(
  params: AgentReviewBundleParams
): AgentReviewBundleResult {
  const {
    projectName,
    brand,
    theme,
    locale,
    preset,
    exportMode,
    baselineMode,
    effectiveTokens,
    diffs,
    definitions,
    contrastAudit,
    includeContrastAudit = true,
    generatedAtIso = new Date().toISOString(),
  } = params;

  const lines: string[] = [];
  const baselineLabel =
    baselineMode === "disk" ? "Current On-Disk File" : "Configured Factory Defaults";

  lines.push(`# Design Token AI Review Bundle — ${projectName}`);
  lines.push("");
  lines.push("## 1. Active Context");
  lines.push(`- **Project:** ${projectName}`);
  lines.push(`- **Brand:** \`${brand.id}\` (${brand.label} — ${brand.tagline})`);
  lines.push(`- **Theme:** \`${theme}\``);
  lines.push(`- **Locale & Direction:** \`${locale.code}\` (${locale.label}, \`dir="${locale.dir}"\`)`);
  lines.push(`- **Target Token File:** \`${brand.targetFileLabel}\``);
  lines.push(`- **Review Preset:** ${preset.label}`);
  lines.push(
    `- **Export Mode:** \`${exportMode}\` (Diff baseline: ${baselineLabel}; ${diffs.length} changed token${diffs.length === 1 ? "" : "s"})`
  );
  lines.push(`- **Generated At:** \`${generatedAtIso}\``);
  lines.push("");

  lines.push("## 2. Review Focus & Critique Checklist");
  lines.push(preset.focusPrompt);
  lines.push("");
  for (const item of preset.checklist) {
    lines.push(`- [ ] ${item}`);
  }
  lines.push("");

  lines.push("## 3. Token Payload");
  if (exportMode === "diff") {
    if (diffs.length === 0) {
      lines.push(
        `No tokens differ from **${baselineLabel}** in the active scope (\`${brand.id}\` / \`${theme}\` / \`${locale.code}\`). Switch to **Full Snapshot** mode if you want the agent to critique the complete baseline palette and typography.`
      );
    } else {
      lines.push(`### Modified Tokens (\`before -> after\` vs. ${baselineLabel})`);
      lines.push("| Token | Group | Before | After |");
      lines.push("| :--- | :--- | :--- | :--- |");
      for (const entry of diffs) {
        lines.push(
          `| \`${entry.tokenId}\` | ${entry.group} | \`${entry.before || "(unset)"}\` | \`${entry.after}\` |`
        );
      }
      lines.push("");
      lines.push("### Changed Tokens (`token -> value`)");
      lines.push("```text");
      for (const entry of diffs) {
        lines.push(`${entry.tokenId} -> ${entry.after}`);
      }
      lines.push("```");
    }
  } else {
    const defById = new Map<string, TokenDefinition>(
      definitions.map((def) => [def.id, def])
    );
    const diffById = new Map<string, TokenDiffEntry>(
      diffs.map((entry) => [entry.tokenId, entry])
    );
    const sortedKeys = Object.keys(effectiveTokens).sort();

    lines.push(`### Full Active Token Snapshot (${sortedKeys.length} tokens)`);
    lines.push("| Token | Category | Value | Status |");
    lines.push("| :--- | :--- | :--- | :--- |");
    for (const key of sortedKeys) {
      const value = effectiveTokens[key] ?? "";
      const def = defById.get(key);
      const diff = diffById.get(key);
      const status = diff ? `changed (was \`${diff.before || "unset"}\`)` : "unchanged";
      lines.push(
        `| \`${key}\` | ${def?.category ?? "custom"} | \`${value}\` | ${status} |`
      );
    }
  }
  lines.push("");

  if (includeContrastAudit) {
    lines.push("## 4. Computed WCAG 2.1 Contrast Audit");
    lines.push(
      `Summary: **${contrastAudit.passCount} passing**, **${contrastAudit.failCount} failing** across ${contrastAudit.evaluations.length} checked pairs.`
    );
    lines.push("");
    if (contrastAudit.evaluations.length > 0) {
      lines.push("| Pair | Foreground | Background | Ratio | Grade |");
      lines.push("| :--- | :--- | :--- | :--- | :--- |");
      for (const ev of contrastAudit.evaluations) {
        const badge = ev.passes ? `PASS (${ev.grade})` : `FAIL (${ev.grade})`;
        lines.push(
          `| ${ev.label} | \`${ev.foregroundToken}\` (\`${ev.foregroundHex}\`) | \`${ev.backgroundToken}\` (\`${ev.backgroundHex}\`) | **${ev.ratioLabel}** | ${badge} |`
        );
      }
    }

    const activeWarnings = [
      ...contrastAudit.evaluations
        .filter((ev) => !ev.passes && ev.warning)
        .map((ev) => `- **Contrast Failure:** ${ev.warning}`),
      ...contrastAudit.warnings.map(
        (warn) => `- **${warn.title}:** ${warn.message}`
      ),
    ];

    if (activeWarnings.length > 0) {
      lines.push("");
      lines.push("### Active Warnings & Guardrails");
      lines.push(...activeWarnings);
    }
    lines.push("");
  }

  lines.push("## 5. Machine-Importable Patch Response Format");
  lines.push(
    "When proposing token refinements, include a concise rationale followed by a **JSON patch block** matching this exact schema so it can be pasted directly into the Token Studio **Import Patch** action:"
  );
  lines.push("");

  const sampleTokens: TokenMap = {};
  if (exportMode === "diff" && diffs.length > 0) {
    for (const entry of diffs) {
      sampleTokens[entry.tokenId] = entry.after;
    }
  } else {
    const sampleKeys = Object.keys(effectiveTokens).slice(0, 4);
    for (const key of sampleKeys) {
      const val = effectiveTokens[key];
      if (val) {
        sampleTokens[key] = val;
      }
    }
  }

  const patchTemplate = {
    version: 1,
    brand: brand.id,
    theme,
    locale: locale.code,
    tokens: sampleTokens,
  };

  lines.push("```json");
  lines.push(JSON.stringify(patchTemplate, null, 2));
  lines.push("```");

  const markdown = lines.join("\n");
  return {
    markdown,
    estimatedTokens: Math.ceil(markdown.length / 4),
    changedCount: diffs.length,
    totalCount: Object.keys(effectiveTokens).length,
  };
}
