# Token Studio

**A standalone, zero-footprint, framework-agnostic local developer studio for inspecting, editing, auditing, and persisting design tokens.**

Run a single command in any project—Next.js, Vite, React, Vue, Svelte, Astro, or plain HTML/CSS—without adding routes, Vite plugins, API handlers, or CSS directives to your application.

```bash
npx css-token-studio
# -> Token Studio listening on http://127.0.0.1:8282
```

---

## Why Token Studio?

- **Zero Host-App Pollution:** Ships as a self-contained CLI with a prebuilt static UI (`dist/ui/`). Zero React, Tailwind, or bundler coupling with your app, and zero risk of shipping disk-writing dev endpoints to production.
- **Token File as Single Source of Truth:** Edits your CSS Custom Properties, Tailwind CSS v4 `@theme` stylesheets, or W3C DTCG JSON files surgically—preserving comments, formatting, and non-token rules.
- **First-Class Modern Color Spaces (`OKLCH` / `HEX` / `HSL` / `RGB`):** Powered by `culori` for perceptual `OKLCH (L / C / H)` sliders, sRGB gamut clipping indicators, live WCAG 2.1 contrast badges, native `EyeDropper`, and format-preserving saves.
- **Smart Role Inference (`init` & `--infer-roles`):** Automatically maps your project's CSS variable names to semantic roles (`canvas`, `surface`, `ink`, `primary`, `success`, etc.) using name patterns plus luminance/contrast verification—while keeping manual overrides intact.
- **3-Tier Isolated Preview Canvas:**
  1. **Tier 1 (Zero-Config Specimens):** Pure semantic HTML + CSS variables inside a strictly sandboxed `<iframe>` (zero external UI libraries).
  2. **Tier 2 (Custom Specimens):** Supply your own HTML/CSS component templates via `preview.specimens` using your project's `var(--...)` tokens.
  3. **Tier 3 (Live App Side-by-Side):** Optional tab embedding your running dev server (`preview.url`) to see native HMR updates as you save tokens.
- **Automatic Conditional RTL & BiDi Support:** Automatically detects RTL locales (`Intl.Locale` + BCP-47 fallback) and reveals RTL/BiDi preview controls only when RTL locales are configured.
- **Live Two-Way Sync:** Watches your token file (`fs.watch`) and pushes external edits (from your IDE, Git, or an AI coding agent) to the browser over WebSocket.
- **AI Agent Review & Patch Import:** Generates Markdown review bundles (Diff or Full Snapshot) with computed WCAG 2.1 contrast tables and imports agent-proposed JSON/line patches with a live diff preview.

---

## Quick Start

### Option 1: Zero-Config
Run directly in your project root (auto-discovers `globals.css`, `index.css`, `tokens.css`, or pass an entry path):

```bash
npx css-token-studio ./src/app/globals.css
```

### Option 2: Initialize a Config File
Scan your stylesheet, auto-detect themes & locales, infer semantic roles, and generate `token-studio.config.ts`:

```bash
npx css-token-studio init ./src/app/globals.css
```

Then start the Studio:

```bash
npx css-token-studio
```

---

## CLI Reference

| Command / Flag | Description |
| :--- | :--- |
| `npx css-token-studio [entry]` | Start the local Studio server. Auto-discovers `token-studio.config.{ts,mts,js,mjs,json}` or runs zero-config on `[entry]`. |
| `npx css-token-studio init [entry]` | Scan `[entry]`, detect themes/locales, infer semantic `roles`, and write `token-studio.config.ts`. |
| `-c, --config <path>` | Load a specific config file (useful for multi-brand monorepos). |
| `-p, --port <number>` | Local HTTP/WebSocket port (default: `8282`). |
| `--no-open` | Start the server without automatically opening your default browser. |
| `--infer-roles` | Infer or update semantic `roles` from the current token file (preserves existing manual mappings unless `--force` is set). |
| `--yes, -y` | Confirm writing inferred config/roles without interactive prompt. |
| `--dry-run` | Print inferred config/roles to stdout without writing to disk. |
| `--force` | Overwrite existing manually mapped roles during `init` or `--infer-roles`. |
| `-h, --help` | Show CLI help. |

---

## Configuration (`token-studio.config.ts`)

A typical configuration is concise and declarative:

```ts
import { defineConfig } from "css-token-studio";

export default defineConfig({
  name: "Acme Design System",
  source: {
    file: "./src/app/globals.css",
    format: "tailwind-v4", // "tailwind-v4" | "css" | "dtcg-json"
    themes: {
      light: ":root",
      dark: ".dark",
    },
  },
  // Optional: omit for English-only LTR (all RTL UI stays hidden)
  locales: [
    "en",
    {
      code: "ar", // Automatically detected as RTL
      fonts: [
        "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap",
      ],
    },
  ],
  roles: {
    canvas: "--surface-canvas",
    surface: "--surface-elevated",
    ink: "--ink-primary",
    primary: "--brand-primary",
  },
  preview: {
    url: "http://localhost:3000",
    specimens: [
      {
        id: "status-card",
        title: "Custom Status Card",
        html: `<div class="demo-card">Custom specimen using your CSS variables</div>`,
        css: `.demo-card { background: var(--surface-elevated); color: var(--ink-primary); padding: 16px; border-radius: 12px; }`,
      },
    ],
  },
});
```

---

## Security Model

Token Studio is built strictly for local development:

- **Loopback-Only Binding:** Binds exclusively to `127.0.0.1` (never `0.0.0.0`).
- **WebSocket Origin Validation:** Rejects non-local or unexpected `Origin` headers on WebSocket `upgrade` with HTTP `403` to prevent Cross-Site WebSocket Hijacking (CSWSH).
- **Strict File Allowlist:** Disk writes are restricted to the configured token source file (and optional `docSync` target), with path traversal (`..`) and CSS value injection guards.
- **Sandboxed Preview `<iframe>`:** Tier 1 & Tier 2 specimens render inside a sandboxed `srcdoc` `<iframe>` without `allow-same-origin`.

---

## Development

```bash
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
```

## License

MIT
