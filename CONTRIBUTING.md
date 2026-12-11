# Contributing to CSS Token Studio

Thank you for considering contributing to **css-token-studio**!

## Local Development Setup

Prerequisites: **Node.js 20+** and **pnpm 10+**.

```bash
pnpm install
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
```

### Trying the Studio Against the Built-in Example

```bash
pnpm run build
node dist/cli.js -c examples/tailwind-v4/token-studio.config.ts --no-open
```

Then open `http://127.0.0.1:8282` in your browser.

## Pull Request Checklist

- Keep changes focused and well-scoped.
- Add or update unit/integration tests in `tests/` for any new feature or bug fix.
- Ensure `pnpm run typecheck`, `pnpm run lint`, `pnpm test`, and `pnpm run build` all pass with zero errors.
- Preserve strict local-only security invariants (`127.0.0.1` binding, HTTP `Host`/`Origin`/`Content-Type` and WebSocket `Origin` checks, symlink-safe path allowlist, and sandboxed preview iframe).
