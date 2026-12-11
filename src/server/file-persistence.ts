import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cssTailwindAdapter } from "../adapters/css-tailwind-adapter";
import { syncMarkdownCssTokenBlock } from "../adapters/docs-markdown-sync";
import { validateTokenKey, validateTokenValue } from "../core/diff";
import type {
  LoadedTokenState,
  PersistenceCapabilities,
  ResetTokenRequest,
  ResetTokenResponse,
  SaveTokenRequest,
  SaveTokenResponse,
  ScopeSelectorRule,
  ScopedTokenSnapshot,
  ScopedTokenUpdate,
  TokenDefinition,
} from "../core/types";

export interface DevTokenTargetConfig {
  targetId: string;
  /** Repo-relative path to the allowlisted CSS token file. */
  relativePath: string;
  fileLabel: string;
  selectorRules: ScopeSelectorRule[];
}

export interface DevTokenServiceConfig {
  /** Absolute path to the repository root directory. */
  repoRoot: string;
  /** Explicit allowlist of CSS files that may be read/written in dev mode. */
  targets: DevTokenTargetConfig[];
  /** Optional allowlisted Markdown doc for opt-in `tokens.css` block sync. */
  optionalDocSync?: {
    relativePath: string;
    fileLabel: string;
    selectorRules: ScopeSelectorRule[];
  };
  /** Optional custom environment check (defaults to `process.env.NODE_ENV === "development"`). */
  isDev?: () => boolean;
}

export class DevPersistenceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "DevPersistenceError";
    this.statusCode = statusCode;
  }
}

const FORBIDDEN_PATH_SEGMENT_RE = /(?:^|\/)\.env(?:\..+)?(?:\/|$)/i;

export function resolveAllowlistedPath(
  repoRoot: string,
  relativePath: string
): string {
  const normalizedRoot = path.resolve(repoRoot);
  if (path.isAbsolute(relativePath) || relativePath.includes("..")) {
    throw new DevPersistenceError(
      `Rejected unsafe relative target path: "${relativePath}"`,
      400
    );
  }
  const posixRel = relativePath.replace(/\\/g, "/");
  if (FORBIDDEN_PATH_SEGMENT_RE.test(posixRel)) {
    throw new DevPersistenceError(
      `Access to restricted path "${relativePath}" is prohibited.`,
      403
    );
  }
  const resolved = path.resolve(normalizedRoot, relativePath);
  if (resolved !== normalizedRoot && !resolved.startsWith(`${normalizedRoot}${path.sep}`)) {
    throw new DevPersistenceError(
      `Target path escapes repository root: "${relativePath}"`,
      403
    );
  }
  const realRoot = existsSync(normalizedRoot)
    ? realpathSync(normalizedRoot)
    : normalizedRoot;
  if (existsSync(resolved)) {
    const realResolved = realpathSync(resolved);
    if (
      realResolved !== realRoot &&
      !realResolved.startsWith(`${realRoot}${path.sep}`)
    ) {
      throw new DevPersistenceError(
        `Symlink target escapes repository root: "${relativePath}"`,
        403
      );
    }
  }
  return resolved;
}

function validateUpdates(updates: ScopedTokenUpdate[]): void {
  if (!Array.isArray(updates) || updates.length === 0) {
    throw new DevPersistenceError("No scoped token updates provided.", 400);
  }
  for (const update of updates) {
    if (!update.scope || typeof update.scope.brand !== "string") {
      throw new DevPersistenceError("Invalid scope in token update payload.", 400);
    }
    if (update.scope.theme !== "light" && update.scope.theme !== "dark") {
      throw new DevPersistenceError("Invalid theme mode in token update payload.", 400);
    }
    if (typeof update.tokens !== "object" || update.tokens === null) {
      throw new DevPersistenceError("Invalid tokens map in update payload.", 400);
    }
    for (const [key, value] of Object.entries(update.tokens)) {
      if (typeof value !== "string") {
        throw new DevPersistenceError(`Token "${key}" must have a string value.`, 400);
      }
      const keyErr = validateTokenKey(key);
      if (keyErr) {
        throw new DevPersistenceError(keyErr, 400);
      }
      const valErr = validateTokenValue(key, value);
      if (valErr) {
        throw new DevPersistenceError(valErr, 400);
      }
    }
  }
}

export interface DevTokenFileService {
  assertDevelopment(): void;
  load(): LoadedTokenState;
  save(request: SaveTokenRequest): SaveTokenResponse;
  reset(request: ResetTokenRequest): ResetTokenResponse;
}

export function createDevTokenFileService(
  config: DevTokenServiceConfig
): DevTokenFileService {
  const checkIsDev =
    config.isDev ?? (() => process.env.NODE_ENV === "development");

  const assertDevelopment = (): void => {
    if (!checkIsDev()) {
      throw new DevPersistenceError(
        "Dev Token Studio persistence is strictly disabled outside development mode.",
        404
      );
    }
  };

  const load = (): LoadedTokenState => {
    assertDevelopment();

    const tokensByScope: ScopedTokenSnapshot = {};
    const themeAliases: Record<string, string> = {};
    const discoveredById = new Map<string, TokenDefinition>();
    const targetCaps: PersistenceCapabilities["targets"] = [];

    for (const target of config.targets) {
      const absPath = resolveAllowlistedPath(config.repoRoot, target.relativePath);
      const exists = existsSync(absPath);
      targetCaps.push({
        targetId: target.targetId,
        fileLabel: target.fileLabel,
        exists,
      });

      if (!exists) continue;
      const cssContent = readFileSync(absPath, "utf8");
      const parsed = cssTailwindAdapter.parse(cssContent, target.selectorRules);

      for (const [scopeKey, map] of Object.entries(parsed.tokensByScope)) {
        tokensByScope[scopeKey] = {
          ...(tokensByScope[scopeKey] ?? {}),
          ...map,
        };
      }
      Object.assign(themeAliases, parsed.themeAliases);
      for (const def of parsed.discoveredDefinitions) {
        if (!discoveredById.has(def.id)) {
          discoveredById.set(def.id, def);
        }
      }
    }

    let docSyncAvailable = false;
    let docSyncFileLabel: string | undefined;
    if (config.optionalDocSync) {
      const docPath = resolveAllowlistedPath(
        config.repoRoot,
        config.optionalDocSync.relativePath
      );
      docSyncAvailable = existsSync(docPath);
      docSyncFileLabel = config.optionalDocSync.fileLabel;
    }

    return {
      capabilities: {
        writable: true,
        environment: process.env.NODE_ENV ?? "development",
        targets: targetCaps,
        docSyncAvailable,
        docSyncFileLabel,
      },
      tokensByScope,
      themeAliases,
      discoveredDefinitions: Array.from(discoveredById.values()),
    };
  };

  const applyUpdatesToTarget = (
    targetId: string,
    updates: ScopedTokenUpdate[],
    syncDocs: boolean
  ): string[] => {
    const target = config.targets.find((item) => item.targetId === targetId);
    if (!target) {
      throw new DevPersistenceError(
        `Unknown or non-allowlisted targetId: "${targetId}".`,
        400
      );
    }

    validateUpdates(updates);

    const absPath = resolveAllowlistedPath(config.repoRoot, target.relativePath);
    if (!existsSync(absPath)) {
      throw new DevPersistenceError(
        `Target token file does not exist: "${target.fileLabel}".`,
        404
      );
    }

    const currentCss = readFileSync(absPath, "utf8");
    const nextCss = cssTailwindAdapter.serialize(
      currentCss,
      updates,
      target.selectorRules
    );
    const writtenFiles: string[] = [];

    if (nextCss !== currentCss) {
      writeFileSync(absPath, nextCss, "utf8");
      writtenFiles.push(target.fileLabel);
    }

    if (syncDocs && config.optionalDocSync) {
      const docPath = resolveAllowlistedPath(
        config.repoRoot,
        config.optionalDocSync.relativePath
      );
      if (existsSync(docPath)) {
        const currentDoc = readFileSync(docPath, "utf8");
        const { updatedMarkdown, matchedBlock } = syncMarkdownCssTokenBlock(
          currentDoc,
          updates,
          config.optionalDocSync.selectorRules
        );
        if (matchedBlock && updatedMarkdown !== currentDoc) {
          writeFileSync(docPath, updatedMarkdown, "utf8");
          writtenFiles.push(config.optionalDocSync.fileLabel);
        }
      }
    }

    return writtenFiles;
  };

  const save = (request: SaveTokenRequest): SaveTokenResponse => {
    assertDevelopment();
    const writtenFiles = applyUpdatesToTarget(
      request.targetId,
      request.updates,
      Boolean(request.syncDocs)
    );
    return {
      ok: true,
      writtenFiles,
      state: load(),
    };
  };

  const reset = (request: ResetTokenRequest): ResetTokenResponse => {
    assertDevelopment();
    if (request.mode === "disk") {
      return {
        ok: true,
        writtenFiles: [],
        state: load(),
      };
    }
    if (request.mode === "factory") {
      if (!request.defaults || request.defaults.length === 0) {
        throw new DevPersistenceError(
          "Factory reset requires configured default updates.",
          400
        );
      }
      const writtenFiles = applyUpdatesToTarget(
        request.targetId,
        request.defaults,
        Boolean(request.syncDocs)
      );
      return {
        ok: true,
        writtenFiles,
        state: load(),
      };
    }
    throw new DevPersistenceError(`Unsupported reset mode.`, 400);
  };

  return {
    assertDevelopment,
    load,
    save,
    reset,
  };
}
