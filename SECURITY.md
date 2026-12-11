# Security Policy

## Scope

CSS Token Studio (`css-token-studio`) is a **local-only developer tool**. It is designed exclusively to run on a developer's local machine against local design token files and must **never** be exposed to the public internet or embedded in production bundles.

### Built-in Guardrails
- **Loopback-only binding:** The local HTTP/WebSocket server binds strictly to `127.0.0.1`.
- **HTTP Host & CSRF Origin validation:** All `/api/*` endpoints enforce a strict local `Host` allowlist (`127.0.0.1:<port>` / `localhost:<port>`), and all mutating `POST` routes require a matching local `Origin` header and `Content-Type: application/json`.
- **WebSocket Origin validation:** The `upgrade` handler rejects missing or non-local `Origin` headers with HTTP `403` to prevent Cross-Site WebSocket Hijacking (CSWSH).
- **Strict file allowlist & symlink containment:** Disk writes are limited to the configured token source file (and optional `docSync` target), with path-traversal (`..`), `realpathSync` symlink containment, restricted path (`.env*`), and CSS value injection checks.
- **Sandboxed preview `<iframe>`:** Specimens render in a sandboxed `srcdoc` iframe without `allow-same-origin`.

## Reporting a Vulnerability

If you discover a security vulnerability (e.g., path traversal, CSS/XSS injection, or CSWSH bypass):

1. **Do not** open a public GitHub issue with exploit details.
2. Report it privately via GitHub Security Advisories ("Report a vulnerability" in the repository's **Security** tab).
3. Include a minimal reproduction, affected version, and suggested mitigation if known.

We aim to acknowledge reports within 48 hours and release a fix promptly.
