import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cssTailwindAdapter } from "../src/adapters/css-tailwind-adapter";
import { buildAgentReviewBundle } from "../src/core/agent-export";
import { resolveTokenValue } from "../src/core/alias";
import {
  detectColorFormat,
  formatColorAs,
  parseColorInfo,
} from "../src/core/color";
import { computeContrastRatio, evaluateContrastAudit } from "../src/core/contrast";
import { parseIncomingTokenPatch, validateTokenValue } from "../src/core/diff";
import { detectTextDirection, hasRtlLocale, resolveLocaleEntries } from "../src/core/locale";
import { inferSemanticRoles } from "../src/core/role-inference";
import {
  resolveEffectiveTokens,
  resolveTargetScopeForEdit,
} from "../src/core/scope-resolution";
import { resolveAllowlistedPath } from "../src/server/file-persistence";
import { buildIframeSrcDoc } from "../src/ui/components/PreviewCanvas";

describe("CSS Token Studio Core", () => {
  it("parses and preserves OKLCH, HSL, RGB, and HEX formats", () => {
    expect(detectColorFormat("oklch(0.62 0.21 264)")).toBe("oklch");
    expect(detectColorFormat("#4f46e5")).toBe("hex");
    expect(detectColorFormat("rgb(15, 23, 42)")).toBe("rgb");
    expect(detectColorFormat("hsl(220 90% 56%)")).toBe("hsl");

    const info = parseColorInfo("oklch(0.62 0.14 264)");
    expect(info).not.toBeNull();
    expect(info?.inSrgbGamut).toBe(true);
    expect(formatColorAs("oklch(0.62 0.14 264)", "oklch")).toContain("oklch(");
  });

  it("computes WCAG 2.1 contrast for OKLCH against HEX", () => {
    const ratio = computeContrastRatio("oklch(0.2 0.02 260)", "#FFFFFF");
    expect(ratio).not.toBeNull();
    expect(ratio!).toBeGreaterThan(10);
  });

  it("resolves CSS var() and W3C DTCG {} aliases safely including cycle protection", () => {
    const tokens = {
      "--slate-50": "#F8FAFC",
      "--slate-900": "#0F172A",
      "--surface-canvas": "var(--slate-50)",
      "--ink-primary": "var(--slate-900)",
      "--cycle-a": "var(--cycle-b)",
      "--cycle-b": "var(--cycle-a)",
      "--missing-fallback": "var(--does-not-exist, #FFFFFF)",
      "--color-brand-primary": "#4338CA",
      "--semantic-primary": "{color.brand.primary}",
    };

    expect(resolveTokenValue("var(--surface-canvas)", tokens)).toBe("#F8FAFC");
    expect(resolveTokenValue("var(--missing-fallback)", tokens)).toBe("#FFFFFF");
    expect(resolveTokenValue("{color.brand.primary}", tokens)).toBe("#4338CA");
    // Cycle terminates without infinite recursion
    expect(resolveTokenValue("var(--cycle-a)", tokens)).toContain("var(");

    const audit = evaluateContrastAudit({
      tokens,
      rules: [
        {
          id: "ink-on-canvas",
          label: "Ink on Canvas",
          foregroundToken: "--ink-primary",
          backgroundToken: "--surface-canvas",
          role: "text",
        },
      ],
      theme: "light",
      roles: {
        canvas: "--surface-canvas",
        ink: "--ink-primary",
      },
    });
    expect(audit.passCount).toBe(1);
    expect(audit.failCount).toBe(0);
    expect(audit.evaluations[0]?.ratio).toBeGreaterThan(14);
  });

  it("validates OKLCH and alias color values and rejects CSS injection", () => {
    const colorDef = {
      id: "--ds-brand-primary",
      label: "Brand Primary",
      group: "brand",
      category: "color" as const,
      valueType: "color" as const,
    };

    expect(
      validateTokenValue("--ds-brand-primary", "oklch(0.55 0.22 264)", colorDef)
    ).toBeNull();
    expect(
      validateTokenValue("--ds-brand-primary", "var(--indigo-600)", colorDef)
    ).toBeNull();
    expect(
      validateTokenValue("--ds-brand-primary", "#fff; body { display: none; }", colorDef)
    ).not.toBeNull();
  });

  it("detects RTL/LTR automatically and hides RTL when only LTR locales exist", () => {
    expect(detectTextDirection("fa")).toBe("rtl");
    expect(detectTextDirection("ar")).toBe("rtl");
    expect(detectTextDirection("en")).toBe("ltr");
    expect(detectTextDirection("de")).toBe("ltr");

    const ltrOnly = resolveLocaleEntries(["en", "de"]);
    expect(hasRtlLocale(ltrOnly)).toBe(false);

    const bilingual = resolveLocaleEntries(["en", "fa"]);
    expect(hasRtlLocale(bilingual)).toBe(true);
  });

  it("infers semantic roles with luminance verification (including aliases) and preserves manual overrides", () => {
    const css = `
      :root {
        --slate-50: #FAFAFA;
        --ds-surface-canvas: var(--slate-50);
        --ds-surface-elevated: #FFFFFF;
        --ds-ink-primary: #111827;
        --ds-brand-primary: oklch(0.52 0.22 264);
        --ds-status-success: #16A34A;
      }
      .dark {
        --ds-surface-canvas: #0B0F17;
        --ds-ink-primary: #F9FAFB;
      }
    `;
    const parsed = cssTailwindAdapter.parse(css, [
      { scope: { brand: "default", theme: "light" }, selectors: [":root"], primarySelector: ":root" },
      { scope: { brand: "default", theme: "dark" }, selectors: [".dark"], primarySelector: ".dark" },
    ]);

    const result = inferSemanticRoles({
      definitions: parsed.discoveredDefinitions,
      lightTokens: parsed.tokensByScope["default::light"] ?? {},
      darkTokens: parsed.tokensByScope["default::dark"],
      existingRoles: { primary: "--custom-manual-primary" },
    });

    expect(result.roles.canvas).toBe("--ds-surface-canvas");
    expect(result.roles.surface).toBe("--ds-surface-elevated");
    expect(result.roles.ink).toBe("--ds-ink-primary");
    expect(result.roles.primary).toBe("--custom-manual-primary");
    expect(result.roles.success).toBe("--ds-status-success");
  });

  it("blocks path traversal, .env secrets, and escaping symlinks in file-persistence", () => {
    expect(() => resolveAllowlistedPath("/repo", "../.env")).toThrow();
    expect(() => resolveAllowlistedPath("/repo", ".env.prod")).toThrow();

    const outsideDir = mkdtempSync(path.join(os.tmpdir(), "cts-outside-"));
    const repoDir = mkdtempSync(path.join(os.tmpdir(), "cts-repo-"));
    try {
      const secretFile = path.join(outsideDir, "secret.css");
      writeFileSync(secretFile, ":root { --a: #fff; }\n", "utf8");
      const escapeLink = path.join(repoDir, "escape.css");
      symlinkSync(secretFile, escapeLink);
      expect(() => resolveAllowlistedPath(repoDir, "escape.css")).toThrow(/Symlink/);
    } finally {
      rmSync(outsideDir, { recursive: true, force: true });
      rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it("parses JSON and line-based AI agent patches and builds Markdown review bundles", () => {
    const defs = [
      {
        id: "--brand-primary",
        label: "Brand Primary",
        group: "brand",
        category: "color" as const,
        valueType: "color" as const,
      },
    ];
    const jsonPatch = parseIncomingTokenPatch(
      JSON.stringify({
        theme: "dark",
        tokens: { "--brand-primary": "#6366F1" },
      }),
      defs
    );
    expect(jsonPatch.ok).toBe(true);
    if (jsonPatch.ok) {
      expect(jsonPatch.targetTheme).toBe("dark");
      expect(jsonPatch.tokens["--brand-primary"]).toBe("#6366F1");
    }

    const linePatch = parseIncomingTokenPatch("--brand-primary -> oklch(0.58 0.2 264)", defs);
    expect(linePatch.ok).toBe(true);
    if (linePatch.ok) {
      expect(linePatch.tokens["--brand-primary"]).toBe("oklch(0.58 0.2 264)");
    }

    const bundle = buildAgentReviewBundle({
      projectName: "Demo UI",
      brand: {
        id: "default",
        label: "Demo UI",
        tagline: "tokens.css",
        targetId: "primary",
        targetFileLabel: "tokens.css",
        defaultTheme: "light",
        defaultLocale: "en",
        supportedThemes: ["light", "dark"],
        supportedLocales: ["en"],
        typographyScale: [],
        selectorRules: [],
        factoryDefaults: {},
      },
      theme: "light",
      locale: {
        code: "en",
        label: "English (en)",
        dir: "ltr",
        sampleHeading: "Heading",
        sampleBody: "Body",
        sampleMeta: "Meta",
      },
      preset: {
        id: "wcag-contrast",
        label: "WCAG Audit",
        shortDescription: "Audit contrast",
        focusPrompt: "Check WCAG AA.",
        checklist: ["Verify 4.5:1 text contrast."],
      },
      exportMode: "full",
      baselineMode: "disk",
      effectiveTokens: { "--brand-primary": "#4338CA" },
      diffs: [],
      definitions: defs,
      contrastAudit: { evaluations: [], warnings: [], passCount: 0, failCount: 0 },
    });
    expect(bundle.markdown).toContain("Demo UI");
    expect(bundle.markdown).toContain("--brand-primary");
  });

  it("resolves theme-invariant typography/spacing across dark mode and routes locale overrides to locale scope", () => {
    const defs = [
      { id: "--ds-surface-canvas", label: "Canvas", group: "surfaces", category: "color" as const, valueType: "color" as const },
      { id: "--ds-font-sans", label: "Font Sans", group: "typography", category: "typography" as const, valueType: "fontFamily" as const },
      { id: "--ds-leading-body", label: "Leading Body", group: "typography", category: "typography" as const, valueType: "number" as const },
      { id: "--ds-leading-heading", label: "Leading Heading", group: "typography", category: "typography" as const, valueType: "number" as const },
      { id: "--ds-space-card", label: "Space Card", group: "spacing", category: "spacing" as const, valueType: "dimension" as const },
    ];
    const defById = new Map(defs.map((d) => [d.id, d]));
    const tokensByScope = {
      "default::light": {
        "--ds-surface-canvas": "#FFFFFF",
        "--ds-font-sans": '"Plus Jakarta Sans", sans-serif',
        "--ds-leading-body": "1.55",
        "--ds-leading-heading": "1.25",
        "--ds-space-card": "1.25rem",
      },
      "default::dark": {
        "--ds-surface-canvas": "#0B0F17",
      },
      "default::light::fa": {
        "--ds-font-sans": '"Vazirmatn", sans-serif',
        "--ds-leading-body": "1.9",
      },
    };

    // Dark mode in EN inherits typography & spacing from light
    const darkEn = resolveEffectiveTokens({ tokensByScope, theme: "dark", localeCode: "en", defById });
    expect(darkEn["--ds-surface-canvas"]).toBe("#0B0F17");
    expect(darkEn["--ds-leading-body"]).toBe("1.55");
    expect(darkEn["--ds-space-card"]).toBe("1.25rem");

    // FA mode applies FA overrides over base
    const darkFa = resolveEffectiveTokens({ tokensByScope, theme: "dark", localeCode: "fa", defById });
    expect(darkFa["--ds-font-sans"]).toBe('"Vazirmatn", sans-serif');
    expect(darkFa["--ds-leading-body"]).toBe("1.9");

    // Editing --ds-leading-body in FA targets default::light::fa; editing --ds-space-card targets default::light
    expect(
      resolveTargetScopeForEdit({ tokenId: "--ds-leading-body", theme: "dark", localeCode: "fa", tokensByScope, defById })
    ).toBe("default::light::fa");
    expect(
      resolveTargetScopeForEdit({ tokenId: "--ds-space-card", theme: "dark", localeCode: "fa", tokensByScope, defById })
    ).toBe("default::light");
  });

  it("renders typography leading, tracking, auto-loaded preset fonts, and escaped specimen CSS inside PreviewCanvas srcDoc", () => {
    const html = buildIframeSrcDoc({
      state: {
        name: "Demo",
        sourceFile: "globals.css",
        format: "tailwind-v4",
        hasConfigFile: true,
        locales: resolveLocaleEntries(["en"]),
        hasRtl: false,
        roles: { fontSans: "--ds-font-sans", canvas: "--ds-surface-canvas", ink: "--ds-ink-primary" },
        groups: {},
        contrastRules: [],
        preview: {
          fonts: [],
          specimens: [
            {
              id: "custom",
              title: "Custom",
              html: "<div>Hello</div>",
              css: ".x { color: red; } </style><script>alert(1)</script>",
            },
          ],
        },
        aiReview: { presets: [] },
        docSyncAvailable: false,
        tokensByScope: {},
        initialSnapshot: {},
        themeAliases: {},
        definitions: [],
        contrastAudit: {
          light: { evaluations: [], warnings: [], passCount: 0, failCount: 0 },
          dark: { evaluations: [], warnings: [], passCount: 0, failCount: 0 },
        },
      },
      activeTheme: "light",
      activeLocale: resolveLocaleEntries(["en"])[0]!,
      activeTokens: {
        "--ds-font-sans": '"Inter", system-ui, sans-serif',
        "--ds-leading-body": "2.1",
        "--ds-leading-heading": "1.6",
      },
      definitions: [
        { id: "--ds-font-sans", label: "Font Sans", group: "typography", category: "typography", valueType: "fontFamily" },
        { id: "--ds-leading-body", label: "Leading Body", group: "typography", category: "typography", valueType: "number" },
        { id: "--ds-leading-heading", label: "Leading Heading", group: "typography", category: "typography", valueType: "number" },
      ],
    });

    expect(html).toContain("--ds-leading-body: 2.1;");
    expect(html).toContain("--ds-leading-heading: 1.6;");
    expect(html).toContain("fonts.googleapis.com/css2?family=Inter");
    expect(html).toContain("var(--ds-leading-body");
    expect(html).toContain("var(--ds-leading-heading");
    expect(html).not.toContain("</style><script>");
    expect(html).toContain("<\\/style>");
  });
});

