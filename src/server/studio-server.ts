import { existsSync, readFileSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { buildSelectorRules } from "../cli/config-loader";
import { getTokenAdapter } from "../adapters";
import { syncMarkdownCssTokenBlock } from "../adapters/docs-markdown-sync";
import { buildAgentReviewBundle, type AgentExportMode } from "../core/agent-export";
import type { ResolvedTokenStudioConfig, SemanticRoles } from "../core/config";
import { evaluateContrastAudit } from "../core/contrast";
import {
  computeScopedDiff,
  parseIncomingTokenPatch,
  validateTokenKey,
  validateTokenValue,
} from "../core/diff";
import { hasRtlLocale } from "../core/locale";
import { deriveContrastRulesFromRoles, inferSemanticRoles } from "../core/role-inference";
import { resolveEffectiveTokens } from "../core/scope-resolution";
import type {
  BrandConfig,
  ScopedTokenSnapshot,
  ScopedTokenUpdate,
  ThemeMode,
  TokenDefinition,
} from "../core/types";
import { DevPersistenceError, resolveAllowlistedPath } from "./file-persistence";

export interface StudioServerOptions {
  config: ResolvedTokenStudioConfig;
  port?: number;
  uiDir?: string;
}

export interface StudioServerHandle {
  port: number;
  url: string;
  close: () => Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function resolveDefaultUiDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, "ui"),
    path.resolve(currentDir, "../ui"),
    path.resolve(currentDir, "../../dist/ui"),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return candidates[0]!;
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 2 * 1024 * 1024) {
      throw new DevPersistenceError("Request payload too large.", 413);
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new DevPersistenceError("Invalid JSON request body.", 400);
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function buildStatePayload(
  config: ResolvedTokenStudioConfig,
  initialSnapshot: ScopedTokenSnapshot
) {
  const selectorRules = buildSelectorRules(config);
  const adapter = getTokenAdapter(config.source.format);
  const sourceContent = readFileSync(config.source.absFile, "utf8");
  const parsed = adapter.parse(sourceContent, selectorRules);

  // Merge group overrides if configured
  const definitions: TokenDefinition[] = parsed.discoveredDefinitions.map((def) => {
    for (const [groupId, override] of Object.entries(config.groups)) {
      const matched = Array.isArray(override.match)
        ? override.match.includes(def.id)
        : override.match.test(def.id);
      if (matched) {
        return { ...def, group: groupId };
      }
    }
    return def;
  });

  const defById = new Map(definitions.map((d) => [d.id, d]));
  const primaryLocale = config.locales[0];
  const lightTokens = resolveEffectiveTokens({
    tokensByScope: parsed.tokensByScope,
    theme: "light",
    localeCode: primaryLocale?.code ?? "en",
    defById,
  });
  const darkTokens = resolveEffectiveTokens({
    tokensByScope: parsed.tokensByScope,
    theme: "dark",
    localeCode: primaryLocale?.code ?? "en",
    defById,
  });

  const lightAudit = evaluateContrastAudit({
    tokens: lightTokens,
    rules: config.contrastRules,
    theme: "light",
    roles: config.roles,
    localeConfig: primaryLocale
      ? {
          code: primaryLocale.code,
          label: primaryLocale.label,
          dir: primaryLocale.dir,
          sampleHeading: primaryLocale.samples.heading,
          sampleBody: primaryLocale.samples.body,
          sampleMeta: primaryLocale.samples.meta,
          sampleBidiFragment: primaryLocale.samples.bidiFragment,
        }
      : undefined,
  });

  const darkAudit = evaluateContrastAudit({
    tokens: darkTokens,
    rules: config.contrastRules,
    theme: "dark",
    roles: config.roles,
  });

  return {
    name: config.name,
    sourceFile: config.source.file,
    format: config.source.format,
    hasConfigFile: Boolean(config.configPath),
    locales: config.locales,
    hasRtl: hasRtlLocale(config.locales),
    roles: config.roles,
    groups: Object.fromEntries(
      Object.entries(config.groups).map(([k, v]) => [k, { label: v.label }])
    ),
    contrastRules: config.contrastRules,
    preview: config.preview,
    aiReview: config.aiReview,
    docSyncAvailable: Boolean(config.docSync && existsSync(config.docSync.absFile)),
    docSyncLabel: config.docSync?.label,
    tokensByScope: parsed.tokensByScope,
    initialSnapshot,
    themeAliases: parsed.themeAliases,
    definitions,
    contrastAudit: {
      light: lightAudit,
      dark: darkAudit,
    },
  };
}

export async function startStudioServer(
  options: StudioServerOptions
): Promise<StudioServerHandle> {
  const { config, port = 8282 } = options;
  const uiDir = options.uiDir ?? resolveDefaultUiDir();
  const resolvedUiDir = path.resolve(uiDir);
  const selectorRules = buildSelectorRules(config);
  const adapter = getTokenAdapter(config.source.format);

  // Capture initial disk snapshot on launch as reset baseline
  const initialParsed = adapter.parse(
    readFileSync(config.source.absFile, "utf8"),
    selectorRules
  );
  const initialSnapshot: ScopedTokenSnapshot = initialParsed.tokensByScope;

  let boundPort = port;
  let allowedOrigins = new Set<string>([
    `http://127.0.0.1:${boundPort}`,
    `http://localhost:${boundPort}`,
  ]);
  let allowedHosts = new Set<string>([
    `127.0.0.1:${boundPort}`,
    `localhost:${boundPort}`,
  ]);

  let suppressWatchUntil = 0;
  const clients = new Set<WebSocket>();

  const broadcastState = () => {
    if (clients.size === 0) return;
    try {
      const payload = JSON.stringify({
        type: "tokens-updated",
        state: buildStatePayload(config, initialSnapshot),
      });
      for (const client of clients) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload);
        }
      }
    } catch {
      // Ignore transient read errors during external atomic saves
    }
  };

  let watchDebounce: NodeJS.Timeout | null = null;
  let watcher: FSWatcher | null = null;
  try {
    watcher = watch(config.source.absFile, () => {
      if (Date.now() < suppressWatchUntil) return;
      if (watchDebounce) clearTimeout(watchDebounce);
      watchDebounce = setTimeout(broadcastState, 120);
    });
  } catch {
    // Non-fatal if fs.watch is unavailable
  }

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", `http://127.0.0.1:${boundPort}`);
      const pathname = reqUrl.pathname;

      // Enforce Host header and CSRF Origin/Content-Type guards on all API routes
      if (pathname.startsWith("/api/")) {
        const hostHeader = req.headers.host;
        if (!hostHeader || !allowedHosts.has(hostHeader)) {
          sendJson(res, 403, { error: "Forbidden Host header." });
          return;
        }
        if (req.method !== "GET" && req.method !== "HEAD") {
          const origin = req.headers.origin;
          if (!origin || !allowedOrigins.has(origin)) {
            sendJson(res, 403, { error: "Forbidden or missing Origin header." });
            return;
          }
          const contentType = req.headers["content-type"] ?? "";
          if (!contentType.toLowerCase().startsWith("application/json")) {
            sendJson(res, 415, { error: "Content-Type must be application/json." });
            return;
          }
        }
      }

      if (req.method === "GET" && pathname === "/api/studio/state") {
        sendJson(res, 200, buildStatePayload(config, initialSnapshot));
        return;
      }

      if (req.method === "POST" && pathname === "/api/studio/save") {
        const body = await readJsonBody<{
          updates: ScopedTokenUpdate[];
          syncDocs?: boolean;
        }>(req);

        if (!Array.isArray(body.updates) || body.updates.length === 0) {
          throw new DevPersistenceError("No token updates provided.", 400);
        }

        const relSource = path.relative(config.projectRoot, config.source.absFile);
        const safeSourcePath = resolveAllowlistedPath(config.projectRoot, relSource);

        const currentSource = readFileSync(safeSourcePath, "utf8");
        const parsedCurrent = adapter.parse(currentSource, selectorRules);
        const defById = new Map(
          parsedCurrent.discoveredDefinitions.map((d) => [d.id, d])
        );

        for (const update of body.updates) {
          for (const [key, val] of Object.entries(update.tokens)) {
            const keyErr = validateTokenKey(key);
            if (keyErr) throw new DevPersistenceError(keyErr, 400);
            const valErr = validateTokenValue(key, val, defById.get(key));
            if (valErr) throw new DevPersistenceError(valErr, 400);
          }
        }

        const nextSource = adapter.serialize(
          currentSource,
          body.updates,
          selectorRules
        );

        const writtenFiles: string[] = [];
        if (nextSource !== currentSource) {
          suppressWatchUntil = Date.now() + 350;
          writeFileSync(safeSourcePath, nextSource, "utf8");
          writtenFiles.push(config.source.file);
        }

        if (body.syncDocs && config.docSync) {
          const relDoc = path.relative(config.projectRoot, config.docSync.absFile);
          const safeDocPath = resolveAllowlistedPath(config.projectRoot, relDoc);
          if (existsSync(safeDocPath)) {
            const currentDoc = readFileSync(safeDocPath, "utf8");
            const { updatedMarkdown, matchedBlock } = syncMarkdownCssTokenBlock(
              currentDoc,
              body.updates,
              selectorRules
            );
            if (matchedBlock && updatedMarkdown !== currentDoc) {
              writeFileSync(safeDocPath, updatedMarkdown, "utf8");
              writtenFiles.push(config.docSync.label);
            }
          }
        }

        const nextState = buildStatePayload(config, initialSnapshot);
        sendJson(res, 200, { ok: true, writtenFiles, state: nextState });
        return;
      }

      if (req.method === "POST" && pathname === "/api/studio/reset") {
        const body = await readJsonBody<{ mode?: "disk" | "initial"; syncDocs?: boolean }>(req);
        const writtenFiles: string[] = [];

        if (body.mode === "initial") {
          const updates: ScopedTokenUpdate[] = Object.entries(initialSnapshot).map(
            ([scopeKey, tokens]) => {
              const parts = scopeKey.split("::");
              return {
                scope: {
                  brand: "default",
                  theme: parts[1] === "dark" ? "dark" : "light",
                  ...(parts[2] ? { locale: parts[2] } : {}),
                },
                tokens,
              };
            }
          );

          const relSource = path.relative(config.projectRoot, config.source.absFile);
          const safeSourcePath = resolveAllowlistedPath(config.projectRoot, relSource);

          const currentSource = readFileSync(safeSourcePath, "utf8");
          const nextSource = adapter.serialize(
            currentSource,
            updates,
            selectorRules
          );
          if (nextSource !== currentSource) {
            suppressWatchUntil = Date.now() + 350;
            writeFileSync(safeSourcePath, nextSource, "utf8");
            writtenFiles.push(config.source.file);
          }
        }

        sendJson(res, 200, {
          ok: true,
          writtenFiles,
          state: buildStatePayload(config, initialSnapshot),
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/studio/infer-roles") {
        const body = await readJsonBody<{
          force?: boolean;
          apply?: boolean;
          roles?: Partial<SemanticRoles>;
        }>(req);

        const sourceContent = readFileSync(config.source.absFile, "utf8");
        const parsed = adapter.parse(sourceContent, selectorRules);
        const result = inferSemanticRoles({
          definitions: parsed.discoveredDefinitions,
          lightTokens: parsed.tokensByScope["default::light"] ?? {},
          darkTokens: parsed.tokensByScope["default::dark"],
          existingRoles: body.roles ?? config.roles,
          force: Boolean(body.force),
        });

        if (body.apply) {
          config.roles = body.roles ?? result.roles;
          const derived = deriveContrastRulesFromRoles(config.roles);
          const merged = new Map(derived.map((r) => [r.id, r]));
          for (const r of config.contrastRules) merged.set(r.id, r);
          config.contrastRules = Array.from(merged.values());
        }

        sendJson(res, 200, {
          ok: true,
          ...result,
          state: buildStatePayload(config, initialSnapshot),
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/studio/parse-patch") {
        const body = await readJsonBody<{ rawInput?: string }>(req);
        const sourceContent = readFileSync(config.source.absFile, "utf8");
        const parsed = adapter.parse(sourceContent, selectorRules);
        const outcome = parseIncomingTokenPatch(
          body.rawInput ?? "",
          parsed.discoveredDefinitions
        );
        sendJson(res, outcome.ok ? 200 : 400, outcome);
        return;
      }

      if (req.method === "POST" && pathname === "/api/studio/export-review") {
        const body = await readJsonBody<{
          theme?: ThemeMode;
          localeCode?: string;
          presetId?: string;
          exportMode?: AgentExportMode;
          tokensByScope?: ScopedTokenSnapshot;
        }>(req);

        const theme: ThemeMode = body.theme === "dark" ? "dark" : "light";
        const locale =
          config.locales.find((l) => l.code === body.localeCode) ?? config.locales[0]!;
        const preset =
          config.aiReview.presets.find((p) => p.id === body.presetId) ??
          config.aiReview.presets[0]!;
        const exportMode: AgentExportMode = body.exportMode === "full" ? "full" : "diff";

        const state = buildStatePayload(config, initialSnapshot);
        const currentSnapshot = body.tokensByScope ?? state.tokensByScope;
        const defById = new Map(state.definitions.map((d) => [d.id, d]));
        const effectiveTokens = resolveEffectiveTokens({
          tokensByScope: currentSnapshot,
          theme,
          localeCode: locale.code,
          defById,
        });

        const diffs = computeScopedDiff({
          baseline: state.tokensByScope,
          current: currentSnapshot,
          definitions: state.definitions,
          filterScope: { brand: "default", theme },
        });

        const audit = evaluateContrastAudit({
          tokens: effectiveTokens,
          rules: config.contrastRules,
          theme,
          roles: config.roles,
        });

        const brandProxy: BrandConfig = {
          id: "default",
          label: config.name,
          tagline: config.source.file,
          targetId: "primary",
          targetFileLabel: config.source.file,
          defaultTheme: "light",
          defaultLocale: locale.code,
          supportedThemes: ["light", "dark"],
          supportedLocales: config.locales.map((l) => l.code),
          typographyScale: [],
          selectorRules,
          factoryDefaults: initialSnapshot,
        };

        const bundle = buildAgentReviewBundle({
          projectName: config.name,
          brand: brandProxy,
          theme,
          locale: {
            code: locale.code,
            label: locale.label,
            dir: locale.dir,
            sampleHeading: locale.samples.heading,
            sampleBody: locale.samples.body,
            sampleMeta: locale.samples.meta,
            sampleBidiFragment: locale.samples.bidiFragment,
          },
          preset,
          exportMode,
          baselineMode: "disk",
          effectiveTokens,
          diffs,
          definitions: state.definitions,
          contrastAudit: audit,
        });

        sendJson(res, 200, bundle);
        return;
      }

      // Serve static UI from dist/ui/ with strict path.relative containment
      const cleanPath = pathname === "/" ? "/index.html" : pathname;
      const safeRel = path.posix.normalize(cleanPath).replace(/^\/+/, "");
      if (safeRel.includes("..")) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      let filePath = path.resolve(resolvedUiDir, safeRel);
      const relToUi = path.relative(resolvedUiDir, filePath);
      if (relToUi.startsWith("..") || path.isAbsolute(relToUi)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = path.join(resolvedUiDir, "index.html");
      }

      if (!existsSync(filePath)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(
          "CSS Token Studio UI bundle not found. Rebuild the package with `pnpm run build:ui`."
        );
        return;
      }

      const ext = path.extname(filePath);
      const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Content-Security-Policy": "frame-ancestors 'self'",
      });
      res.end(readFileSync(filePath));
    } catch (err) {
      if (err instanceof DevPersistenceError) {
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : "Internal Server Error",
      });
    }
  });

  // WebSocket server with strict Origin validation (CSWSH prevention)
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});

    const origin = req.headers.origin;
    if (!origin || !allowedOrigins.has(origin)) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }

    const reqUrl = new URL(req.url ?? "/", `http://127.0.0.1:${boundPort}`);
    if (reqUrl.pathname !== "/ws") {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.add(ws);
      ws.on("close", () => clients.delete(ws));
      ws.on("error", () => clients.delete(ws));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  if (address && typeof address === "object") {
    boundPort = address.port;
  }
  allowedOrigins = new Set([
    `http://127.0.0.1:${boundPort}`,
    `http://localhost:${boundPort}`,
  ]);
  allowedHosts = new Set([
    `127.0.0.1:${boundPort}`,
    `localhost:${boundPort}`,
  ]);

  return {
    port: boundPort,
    url: `http://127.0.0.1:${boundPort}`,
    close: async () => {
      if (watchDebounce) clearTimeout(watchDebounce);
      watcher?.close();
      for (const client of clients) client.close();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

