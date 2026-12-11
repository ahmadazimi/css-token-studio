import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { loadStudioConfig } from "../src/cli/config-loader";
import { startStudioServer, type StudioServerHandle } from "../src/server/studio-server";

describe("CSS Token Studio Local Server & Security", () => {
  let tmpDir: string | null = null;
  let server: StudioServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
    if (tmpDir) {
      rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it("serves state, enforces HTTP Origin/Content-Type CSRF guards, persists valid saves/resets, and enforces WebSocket Origin validation", async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "css-token-studio-test-"));
    const cssPath = path.join(tmpDir, "tokens.css");
    writeFileSync(
      cssPath,
      `:root {\n  --ds-surface-canvas: #FFFFFF;\n  --ds-brand-primary: #4338CA;\n}\n.dark {\n  --ds-surface-canvas: #0B0F17;\n}\n`,
      "utf8"
    );

    const config = await loadStudioConfig({
      cwd: tmpDir,
      entryPath: "tokens.css",
    });

    server = await startStudioServer({ config, port: 0 });
    expect(server.port).toBeGreaterThan(0);

    // 1. GET /api/studio/state
    const stateRes = await fetch(`${server.url}/api/studio/state`);
    expect(stateRes.status).toBe(200);
    const state = (await stateRes.json()) as {
      hasRtl: boolean;
      tokensByScope: Record<string, Record<string, string>>;
    };
    expect(state.hasRtl).toBe(false);
    expect(state.tokensByScope["default::light"]?.["--ds-brand-primary"]).toBe("#4338CA");

    // 2a. POST without Origin is rejected with 403 (CSRF protection)
    const missingOriginRes = await fetch(`${server.url}/api/studio/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        updates: [
          {
            scope: { brand: "default", theme: "light" },
            tokens: { "--ds-brand-primary": "#111111" },
          },
        ],
      }),
    });
    expect(missingOriginRes.status).toBe(403);

    // 2b. POST with foreign Origin is rejected with 403
    const foreignOriginRes = await fetch(`${server.url}/api/studio/save`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        updates: [
          {
            scope: { brand: "default", theme: "light" },
            tokens: { "--ds-brand-primary": "#111111" },
          },
        ],
      }),
    });
    expect(foreignOriginRes.status).toBe(403);

    // 2c. POST with non-JSON Content-Type is rejected with 415
    const wrongContentTypeRes = await fetch(`${server.url}/api/studio/save`, {
      method: "POST",
      headers: {
        Origin: server.url,
        "Content-Type": "text/plain",
      },
      body: "{}",
    });
    expect(wrongContentTypeRes.status).toBe(415);

    // 3. POST /api/studio/save rejects CSS injection
    const badRes = await fetch(`${server.url}/api/studio/save`, {
      method: "POST",
      headers: {
        Origin: server.url,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        updates: [
          {
            scope: { brand: "default", theme: "light" },
            tokens: { "--ds-brand-primary": "#000; body { display: none; }" },
          },
        ],
      }),
    });
    expect(badRes.status).toBe(400);

    // 4. POST /api/studio/save writes valid OKLCH update surgically to disk
    const saveRes = await fetch(`${server.url}/api/studio/save`, {
      method: "POST",
      headers: {
        Origin: server.url,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        updates: [
          {
            scope: { brand: "default", theme: "light" },
            tokens: { "--ds-brand-primary": "oklch(0.55 0.22 264)" },
          },
        ],
      }),
    });
    expect(saveRes.status).toBe(200);
    expect(readFileSync(cssPath, "utf8")).toContain(
      "--ds-brand-primary: oklch(0.55 0.22 264);"
    );

    // 5. POST /api/studio/reset restores initial launch snapshot
    const resetRes = await fetch(`${server.url}/api/studio/reset`, {
      method: "POST",
      headers: {
        Origin: server.url,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "initial" }),
    });
    expect(resetRes.status).toBe(200);
    expect(readFileSync(cssPath, "utf8")).toContain("--ds-brand-primary: #4338CA;");

    // 6. WebSocket rejects foreign Origin with 403 (CSWSH protection)
    const wsRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server!.port}/ws`, {
        headers: { Origin: "https://evil.example.com" },
      });
      ws.on("unexpected-response", (_req, res) => {
        resolve(res.statusCode === 403);
      });
      ws.on("error", () => {});
      ws.on("open", () => {
        ws.close();
        resolve(false);
      });
    });
    expect(wsRejected).toBe(true);

    // 7. WebSocket accepts local Studio Origin
    const wsAccepted = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server!.port}/ws`, {
        headers: { Origin: server!.url },
      });
      ws.on("open", () => {
        ws.close();
        resolve(true);
      });
      ws.on("error", () => resolve(false));
    });
    expect(wsAccepted).toBe(true);
  });

  it("loads and persists W3C DTCG JSON token files without corrupting JSON syntax", async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "css-token-studio-dtcg-"));
    const jsonPath = path.join(tmpDir, "tokens.json");
    writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          color: {
            $type: "color",
            primary: { $value: "#4338CA" },
            canvas: { $value: "#FFFFFF" },
          },
        },
        null,
        2
      ),
      "utf8"
    );

    const config = await loadStudioConfig({
      cwd: tmpDir,
      entryPath: "tokens.json",
    });
    expect(config.source.format).toBe("dtcg-json");

    server = await startStudioServer({ config, port: 0 });

    const stateRes = await fetch(`${server.url}/api/studio/state`);
    expect(stateRes.status).toBe(200);
    const state = (await stateRes.json()) as {
      tokensByScope: Record<string, Record<string, string>>;
      definitions: Array<{ id: string; valueType: string }>;
    };
    expect(state.tokensByScope["default::light"]?.["--color-primary"]).toBe("#4338CA");
    expect(
      state.definitions.find((d) => d.id === "--color-primary")?.valueType
    ).toBe("color");

    const saveRes = await fetch(`${server.url}/api/studio/save`, {
      method: "POST",
      headers: {
        Origin: server.url,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        updates: [
          {
            scope: { brand: "default", theme: "light" },
            tokens: { "--color-primary": "oklch(0.55 0.22 264)" },
          },
        ],
      }),
    });
    expect(saveRes.status).toBe(200);

    const savedJson = JSON.parse(readFileSync(jsonPath, "utf8")) as {
      color: { primary: { $value: string }; canvas: { $value: string } };
    };
    expect(savedJson.color.primary.$value).toBe("oklch(0.55 0.22 264)");
    expect(savedJson.color.canvas.$value).toBe("#FFFFFF");
  });

  it("loads a TypeScript config importing defineConfig from css-token-studio without local node_modules", async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "css-token-studio-cfg-"));
    const cssPath = path.join(tmpDir, "tokens.css");
    writeFileSync(cssPath, ":root { --brand: #4338CA; }\n", "utf8");
    const cfgPath = path.join(tmpDir, "token-studio.config.ts");
    writeFileSync(
      cfgPath,
      [
        'import { defineConfig } from "css-token-studio";',
        "",
        "export default defineConfig({",
        '  name: "Isolated Project",',
        "  source: {",
        '    file: "./tokens.css",',
        '    format: "css",',
        "  },",
        "});",
        "",
      ].join("\n"),
      "utf8"
    );

    const config = await loadStudioConfig({ cwd: tmpDir });
    expect(config.name).toBe("Isolated Project");
    expect(config.source.absFile).toBe(cssPath);
  });
});

