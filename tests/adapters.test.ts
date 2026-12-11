import { describe, expect, it } from "vitest";
import {
  autoDetectThemeSelectors,
  cssTailwindAdapter,
} from "../src/adapters/css-tailwind-adapter";
import { syncMarkdownCssTokenBlock } from "../src/adapters/docs-markdown-sync";
import {
  exportToDtcgJson,
  parseFromDtcgJson,
} from "../src/adapters/dtcg-json-adapter";

describe("CSS Token Studio Adapters", () => {
  it("surgically serializes CSS updates while preserving comments, @theme, and unrelated rules", () => {
    const original = `/* Header comment */
@import "tailwindcss";

@theme {
  --color-primary: var(--ds-brand-primary);
}

:root {
  /* Primary color */
  --ds-brand-primary: oklch(0.51 0.23 264);
  --ds-surface-canvas: #FFFFFF;
}

.dark {
  --ds-surface-canvas: #0B0F17;
}

.unrelated-rule {
  display: grid;
}
`;
    const rules = [
      { scope: { brand: "default", theme: "light" as const }, selectors: [":root"], primarySelector: ":root" },
      { scope: { brand: "default", theme: "dark" as const }, selectors: [".dark"], primarySelector: ".dark" },
    ];

    const parsed = cssTailwindAdapter.parse(original, rules);
    expect(parsed.themeAliases["--ds-brand-primary"]).toBe("--color-primary");
    expect(parsed.tokensByScope["default::light"]?.["--ds-brand-primary"]).toBe(
      "oklch(0.51 0.23 264)"
    );

    const updated = cssTailwindAdapter.serialize(
      original,
      [
        {
          scope: { brand: "default", theme: "light" },
          tokens: { "--ds-brand-primary": "oklch(0.58 0.22 250)" },
        },
        {
          scope: { brand: "default", theme: "dark" },
          tokens: { "--ds-surface-canvas": "#090D16" },
        },
      ],
      rules
    );

    expect(updated).toContain("/* Header comment */");
    expect(updated).toContain("/* Primary color */");
    expect(updated).toContain(".unrelated-rule");
    expect(updated).toContain("--ds-brand-primary: oklch(0.58 0.22 250);");
    expect(updated).toContain("--ds-surface-canvas: #090D16;");
  });

  it("auto-detects light and dark theme selectors from stylesheets", () => {
    const css = `
      :root[data-brand="acme"] { --a: #fff; }
      :root[data-brand="acme"][data-theme="dark"] { --a: #000; }
    `;
    const detected = autoDetectThemeSelectors(css);
    expect(detected.light).toContain(':root[data-brand="acme"]');
    expect(detected.dark).toContain(':root[data-brand="acme"][data-theme="dark"]');
  });

  it("round-trips tokens through W3C DTCG JSON format", () => {
    const defs = [
      {
        id: "--ds-brand-primary",
        label: "Brand Primary",
        group: "brand",
        category: "color" as const,
        valueType: "color" as const,
      },
      {
        id: "--ds-radius-control",
        label: "Radius Control",
        group: "spacing",
        category: "radius" as const,
        valueType: "dimension" as const,
      },
    ];
    const dtcg = exportToDtcgJson(
      {
        "--ds-brand-primary": "#4338CA",
        "--ds-radius-control": "0.625rem",
      },
      defs
    );

    const { tokens: imported } = parseFromDtcgJson(JSON.stringify(dtcg));
    expect(imported["--ds-brand-primary"]).toBe("#4338CA");
    expect(imported["--ds-radius-control"]).toBe("0.625rem");
  });

  it("syncs opt-in Markdown CSS token blocks without disturbing surrounding prose", () => {
    const md = `# Design System

Intro paragraph.

\`\`\`css
:root {
  --ds-brand-primary: #4338CA;
}
\`\`\`

Footer notes.
`;
    const { updatedMarkdown, matchedBlock } = syncMarkdownCssTokenBlock(
      md,
      [
        {
          scope: { brand: "default", theme: "light" },
          tokens: { "--ds-brand-primary": "#2563EB" },
        },
      ],
      [
        {
          scope: { brand: "default", theme: "light" },
          selectors: [":root"],
          primarySelector: ":root",
        },
      ]
    );
    expect(matchedBlock).toBe(true);
    expect(updatedMarkdown).toContain("--ds-brand-primary: #2563EB;");
    expect(updatedMarkdown).toContain("Intro paragraph.");
    expect(updatedMarkdown).toContain("Footer notes.");
  });

  it("parses and serializes tokens inside @layer base and @media (prefers-color-scheme: dark)", () => {
    const css = `
@layer base {
  :root {
    --slate-50: #f8fafc;
    --surface-canvas: var(--slate-50);
    --ink-primary: #0f172a;
    content: "--not-a-token: #ff0000;";
  }
}

@media (prefers-color-scheme: dark) {
  :root {
    --surface-canvas: #0b0f17;
    --ink-primary: #f8fafc;
  }
}
`;
    const detected = autoDetectThemeSelectors(css);
    expect(detected.light).toContain(":root");
    expect(detected.dark).toContain("@media (prefers-color-scheme: dark) :root");

    const rules = [
      { scope: { brand: "default", theme: "light" as const }, selectors: detected.light, primarySelector: ":root" },
      { scope: { brand: "default", theme: "dark" as const }, selectors: detected.dark, primarySelector: ".dark" },
    ];

    const parsed = cssTailwindAdapter.parse(css, rules);
    expect(parsed.tokensByScope["default::light"]?.["--surface-canvas"]).toBe("var(--slate-50)");
    expect(parsed.tokensByScope["default::dark"]?.["--surface-canvas"]).toBe("#0b0f17");
    expect(parsed.tokensByScope["default::light"]?.["--not-a-token"]).toBeUndefined();

    const canvasDef = parsed.discoveredDefinitions.find((d) => d.id === "--surface-canvas");
    expect(canvasDef?.category).toBe("color");
    expect(canvasDef?.valueType).toBe("color");

    const serialized = cssTailwindAdapter.serialize(
      css,
      [
        {
          scope: { brand: "default", theme: "dark" },
          tokens: { "--surface-canvas": "#111827" },
        },
      ],
      rules
    );
    expect(serialized).toContain("--surface-canvas: #111827;");
    expect(serialized).toContain("--surface-canvas: var(--slate-50);");
  });

  it("inherits group-level $type in W3C DTCG JSON and classifies oklch colors", () => {
    const dtcg = {
      color: {
        $type: "color" as const,
        brand: {
          primary: { $value: "oklch(0.55 0.22 264)" },
        },
      },
    };
    const { tokens, definitions } = parseFromDtcgJson(dtcg);
    expect(tokens["--color-brand-primary"]).toBe("oklch(0.55 0.22 264)");
    expect(definitions[0]?.valueType).toBe("color");
    expect(definitions[0]?.category).toBe("color");
  });
});

