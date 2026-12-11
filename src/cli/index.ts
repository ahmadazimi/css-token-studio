#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { autoDetectThemeSelectors, getTokenAdapter, type TokenSourceFormat } from "../adapters";
import { inferSemanticRoles, type RoleInferenceResult } from "../core/role-inference";
import { startStudioServer } from "../server/studio-server";
import {
  buildSelectorRules,
  discoverConfigFile,
  discoverZeroConfigEntry,
  loadStudioConfig,
} from "./config-loader";

interface CliArgs {
  command: "serve" | "init" | "help";
  entry?: string;
  config?: string;
  port: number;
  noOpen: boolean;
  inferRoles: boolean;
  yes: boolean;
  dryRun: boolean;
  force: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    command: "serve",
    port: 8282,
    noOpen: false,
    inferRoles: false,
    yes: false,
    dryRun: false,
    force: false,
  };

  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === "-h" || token === "--help") {
      args.command = "help";
      return args;
    }
    if (token === "-c" || token === "--config") {
      args.config = argv[++i];
      continue;
    }
    if (token === "-p" || token === "--port") {
      const parsed = Number.parseInt(argv[++i] ?? "8282", 10);
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
        args.port = parsed;
      }
      continue;
    }
    if (token === "--no-open") {
      args.noOpen = true;
      continue;
    }
    if (token === "--infer-roles") {
      args.inferRoles = true;
      continue;
    }
    if (token === "--yes" || token === "-y") {
      args.yes = true;
      continue;
    }
    if (token === "--dry-run") {
      args.dryRun = true;
      continue;
    }
    if (token === "--force") {
      args.force = true;
      continue;
    }
    if (!token.startsWith("-")) {
      positional.push(token);
    }
  }

  if (positional[0] === "init") {
    args.command = "init";
    args.entry = positional[1];
  } else if (positional[0]) {
    args.entry = positional[0];
  }

  return args;
}

function printHelp(): void {
  console.log(`
css-token-studio — Standalone Visual Design Token Studio for CSS, Tailwind v4 & W3C DTCG

Usage:
  npx css-token-studio [entry]          Start Studio (auto-discovers config or CSS/JSON entry)
  npx css-token-studio init [entry]     Scan tokens, infer semantic roles, write token-studio.config.ts

Options:
  -c, --config <path>   Load a specific token-studio.config.{ts,js,json}
  -p, --port <number>   Local HTTP/WebSocket port (default: 8282)
  --no-open             Do not automatically open the browser
  --infer-roles         Infer/update semantic roles from the token file
  --yes, -y             Confirm writing inferred config/roles without prompting
  --dry-run             Print inferred roles/config to stdout without writing
  --force               Overwrite existing manually mapped roles during --infer-roles
  -h, --help            Show this help message
`);
}

function formatRolesTsObject(result: RoleInferenceResult, indent = "    "): string {
  const lines: string[] = [];
  for (const [role, tokenId] of Object.entries(result.roles)) {
    if (!tokenId) continue;
    const meta = result.metadata[role];
    const comment =
      meta && !meta.preserved && meta.confidence !== "high"
        ? ` // [${meta.confidence} confidence]`
        : "";
    lines.push(`${indent}${role}: ${JSON.stringify(tokenId)},${comment}`);
  }
  return lines.join("\n");
}

function generateConfigTs(params: {
  name: string;
  entryRel: string;
  format: TokenSourceFormat;
  themes: { light: string[]; dark: string[] };
  locales: string[];
  rolesResult: RoleInferenceResult;
}): string {
  const { name, entryRel, format, themes, locales, rolesResult } = params;
  const lightVal =
    themes.light.length === 1
      ? JSON.stringify(themes.light[0])
      : JSON.stringify(themes.light);
  const darkVal =
    themes.dark.length === 1
      ? JSON.stringify(themes.dark[0])
      : JSON.stringify(themes.dark);
  const localesBlock =
    locales.length > 1
      ? `\n  locales: ${JSON.stringify(locales)},`
      : `\n  // locales omitted -> defaults to ["en"] (LTR-only; RTL UI hidden)`;

  return `import { defineConfig } from "css-token-studio";

export default defineConfig({
  name: ${JSON.stringify(name)},
  source: {
    file: ${JSON.stringify(entryRel.startsWith(".") ? entryRel : `./${entryRel}`)},
    format: ${JSON.stringify(format)},
    themes: {
      light: ${lightVal},
      dark: ${darkVal},
    },
  },${localesBlock}
  roles: {
${formatRolesTsObject(rolesResult)}
  },
});
`;
}

async function confirmPrompt(question: string): Promise<boolean> {
  if (!input.isTTY) return false;
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(`${question} [y/N] `);
    return answer.trim().toLowerCase() === "y" || answer.trim().toLowerCase() === "yes";
  } finally {
    rl.close();
  }
}

function openBrowser(url: string): void {
  const cmd =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "cmd"
        : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
    child.unref();
  } catch {
    // Ignore if headless environment has no browser opener
  }
}

async function handleInit(cwd: string, args: CliArgs): Promise<void> {
  const entryAbs = args.entry
    ? path.resolve(cwd, args.entry)
    : discoverZeroConfigEntry(cwd);
  if (!entryAbs || !existsSync(entryAbs)) {
    console.error(
      "Error: Could not find a CSS or DTCG JSON token file. Pass a path: npx css-token-studio init ./src/app/globals.css"
    );
    process.exit(1);
  }

  const format: TokenSourceFormat = entryAbs.endsWith(".json")
    ? "dtcg-json"
    : "tailwind-v4";
  const fileContent = readFileSync(entryAbs, "utf8");
  const themes =
    format === "dtcg-json"
      ? { light: [":root"], dark: [".dark"] }
      : autoDetectThemeSelectors(fileContent);
  const locales =
    format !== "dtcg-json" &&
    [":lang(fa)", '[lang="fa"]'].some((s) => fileContent.includes(s))
      ? ["en", "fa"]
      : ["en"];

  const selectorRules = [
    {
      scope: { brand: "default", theme: "light" as const },
      selectors: themes.light,
      primarySelector: themes.light[0] ?? ":root",
    },
    {
      scope: { brand: "default", theme: "dark" as const },
      selectors: themes.dark,
      primarySelector: themes.dark[0] ?? ".dark",
    },
  ];
  const adapter = getTokenAdapter(format);
  const parsed = adapter.parse(fileContent, selectorRules);
  const rolesResult = inferSemanticRoles({
    definitions: parsed.discoveredDefinitions,
    lightTokens: parsed.tokensByScope["default::light"] ?? {},
    darkTokens: parsed.tokensByScope["default::dark"],
    force: args.force,
  });

  const configContent = generateConfigTs({
    name: path.basename(cwd) || "Design System",
    entryRel: path.relative(cwd, entryAbs),
    format,
    themes,
    locales,
    rolesResult,
  });

  if (args.dryRun) {
    console.log(configContent);
    return;
  }

  const targetConfigPath = path.resolve(cwd, "token-studio.config.ts");
  if (existsSync(targetConfigPath) && !args.yes && !args.force) {
    const ok = await confirmPrompt(
      `${path.relative(cwd, targetConfigPath)} already exists. Overwrite?`
    );
    if (!ok) {
      console.log("Aborted.");
      return;
    }
  }

  writeFileSync(targetConfigPath, configContent, "utf8");
  console.log(
    `Created ${path.relative(cwd, targetConfigPath)} with ${Object.keys(rolesResult.roles).length} inferred roles.`
  );
}

async function handleInferRolesOnExisting(cwd: string, args: CliArgs): Promise<void> {
  const config = await loadStudioConfig({
    cwd,
    configPath: args.config,
    entryPath: args.entry,
  });

  const selectorRules = buildSelectorRules(config);
  const adapter = getTokenAdapter(config.source.format);
  const sourceContent = readFileSync(config.source.absFile, "utf8");
  const parsed = adapter.parse(sourceContent, selectorRules);

  const rolesResult = inferSemanticRoles({
    definitions: parsed.discoveredDefinitions,
    lightTokens: parsed.tokensByScope["default::light"] ?? {},
    darkTokens: parsed.tokensByScope["default::dark"],
    existingRoles: config.roles,
    force: args.force,
  });

  console.log("\nInferred Semantic Roles:");
  for (const [role, tokenId] of Object.entries(rolesResult.roles)) {
    const meta = rolesResult.metadata[role];
    const tag = meta?.preserved
      ? "preserved"
      : `${meta?.confidence ?? "medium"}`;
    console.log(`  ${role.padEnd(16)} -> ${tokenId} (${tag})`);
  }

  if (args.dryRun || !config.configPath || !config.configPath.endsWith(".ts")) {
    if (!config.configPath) {
      console.log(
        "\nNo token-studio.config.ts found; run `npx css-token-studio init` to write one."
      );
    }
    return;
  }

  const confirmed =
    args.yes ||
    (await confirmPrompt(`Update roles in ${path.relative(cwd, config.configPath)}?`));
  if (!confirmed) {
    console.log("Skipped writing config.");
    return;
  }

  const rawFile = readFileSync(config.configPath, "utf8");
  const rolesBlock = `roles: {\n${formatRolesTsObject(rolesResult)}\n  }`;
  let updatedFile: string;
  if (/roles:\s*\{[\s\S]*?\}/m.test(rawFile)) {
    updatedFile = rawFile.replace(/roles:\s*\{[\s\S]*?\}/m, rolesBlock);
  } else {
    updatedFile = rawFile.replace(/\}\s*\)\s*;?\s*$/, `  ${rolesBlock},\n});\n`);
  }

  writeFileSync(config.configPath, updatedFile, "utf8");
  console.log(`Updated ${path.relative(cwd, config.configPath)}.`);
}

async function main(): Promise<void> {
  const cwd = process.cwd();
  const args = parseArgs(process.argv.slice(2));

  if (args.command === "help") {
    printHelp();
    return;
  }

  if (args.command === "init") {
    await handleInit(cwd, args);
    return;
  }

  if (args.inferRoles) {
    await handleInferRolesOnExisting(cwd, args);
    if (args.dryRun) return;
  }

  const config = await loadStudioConfig({
    cwd,
    configPath: args.config ?? discoverConfigFile(cwd) ?? undefined,
    entryPath: args.entry,
  });

  const handle = await startStudioServer({
    config,
    port: args.port,
  });

  console.log(`\n  CSS Token Studio (${config.name})`);
  console.log(`  Source:  ${config.source.file}`);
  console.log(`  Local:   ${handle.url}\n`);

  if (!args.noOpen) {
    openBrowser(handle.url);
  }

  const shutdown = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

