# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-12-11

### Added
- Standalone CLI (`npx css-token-studio`, `init`, `--infer-roles`, `-c/--config`, `-p/--port`, `--no-open`).
- Prebuilt static Studio UI (`dist/ui/`) using Radix UI primitives, Tailwind CSS v4, and Lucide icons.
- Pro Color Picker Popover powered by `culori/fn` with 1:1 HSV 2D color area, perceptual OKLCH (`H/L/C`) sliders, `HEX`/`OKLCH`/`HSL`/`RGB` format switcher, sRGB gamut indicator, live WCAG 2.1 contrast badge, and `EyeDropper`.
- Flicker-free sandboxed `<iframe>` 3-tier preview canvas with live `postMessage` token updates, localized multi-paragraph reading specimens, hover state demos, and automatic `next/font` `var()` sanitization.
- Full CSS alias (`var(--token)`) and W3C DTCG (`{group.token}`) resolution, `@layer` / `@media (prefers-color-scheme: dark)` CSS parsing, and full W3C DTCG JSON read/write adapter.
- Automatic BCP-47 RTL/LTR detection and conditional RTL UI controls.
- Theme-invariant typography/spacing inheritance across light/dark modes and locale-scoped override resolution.
- Undo/Redo history stack (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) and `fs.watch` + Origin-validated WebSocket two-way sync.
- Strict local-only HTTP `Host`/`Origin`/`Content-Type` CSRF guards, symlink-safe path allowlist, and AI Agent Review Export / Patch Import.
