import React, { useCallback, useEffect, useMemo, useState } from "react";
import * as Select from "@radix-ui/react-select";
import * as Switch from "@radix-ui/react-switch";
import * as Tabs from "@radix-ui/react-tabs";
import {
  Check,
  ChevronDown,
  Download,
  Moon,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  Wand2,
} from "lucide-react";
import { evaluateContrastAudit } from "../core/contrast";
import {
  buildScopedUpdatesFromSnapshot,
  hasAnyScopeChanges,
  resolveEffectiveTokens,
  resolveTargetScopeForEdit,
} from "../core/scope-resolution";
import type { ScopedTokenSnapshot, ThemeMode, TokenDefinition, TokenMap } from "../core/types";
import { ColorPickerPopover } from "./components/ColorPickerPopover";
import { PreviewCanvas } from "./components/PreviewCanvas";
import { ExportReviewDialog, ImportPatchDialog } from "./components/ReviewAndPatchDialogs";
import { DimensionTokenControl, TypographyTokenControl } from "./components/TokenValueControls";
import type { StudioStateResponse } from "./types";

const MAX_HISTORY = 60;

export const App: React.FC = () => {
  const [state, setState] = useState<StudioStateResponse | null>(null);
  const [draftTokens, setDraftTokens] = useState<ScopedTokenSnapshot>({});
  const [past, setPast] = useState<ScopedTokenSnapshot[]>([]);
  const [future, setFuture] = useState<ScopedTokenSnapshot[]>([]);
  const [activeTheme, setActiveTheme] = useState<ThemeMode>("light");
  const [activeLocaleCode, setActiveLocaleCode] = useState<string>("en");
  const [syncDocs, setSyncDocs] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [patchOpen, setPatchOpen] = useState(false);
  const [activePopoverToken, setActivePopoverToken] = useState<string | null>(null);

  const commitDraft = useCallback(
    (updater: (prev: ScopedTokenSnapshot) => ScopedTokenSnapshot) => {
      setDraftTokens((prev) => {
        const next = updater(prev);
        setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
        setFuture([]);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1]!;
      setDraftTokens((current) => {
        setFuture((f) => [current, ...f]);
        return previous;
      });
      return prevPast.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0]!;
      setDraftTokens((current) => {
        setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), current]);
        return next;
      });
      return prevFuture.slice(1);
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  const loadInitial = async () => {
    const res = await fetch("/api/studio/state");
    const data = (await res.json()) as StudioStateResponse;
    setState(data);
    setDraftTokens(data.tokensByScope);
    setPast([]);
    setFuture([]);
    setActiveLocaleCode(data.locales[0]?.code ?? "en");
  };

  useEffect(() => {
    void loadInitial();
  }, []);

  // Live two-way sync over WebSocket when external file edits happen
  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          state?: StudioStateResponse;
        };
        if (msg.type === "tokens-updated" && msg.state) {
          setState(msg.state);
          setDraftTokens(msg.state.tokensByScope);
          setPast([]);
          setFuture([]);
          setStatusMsg("Reloaded external file changes");
        }
      } catch {
        // Ignore malformed WS message
      }
    };
    return () => ws.close();
  }, []);

  const defById = useMemo(
    () => new Map((state?.definitions ?? []).map((d) => [d.id, d])),
    [state]
  );

  const activeTokens: TokenMap = useMemo(
    () =>
      resolveEffectiveTokens({
        tokensByScope: draftTokens,
        theme: activeTheme,
        localeCode: activeLocaleCode,
        defById,
      }),
    [draftTokens, activeTheme, activeLocaleCode, defById]
  );

  const diskTokens: TokenMap = useMemo(
    () =>
      resolveEffectiveTokens({
        tokensByScope: state?.tokensByScope ?? {},
        theme: activeTheme,
        localeCode: activeLocaleCode,
        defById,
      }),
    [state, activeTheme, activeLocaleCode, defById]
  );

  const hasUnsavedChanges = useMemo(
    () => (state ? hasAnyScopeChanges(draftTokens, state.tokensByScope) : false),
    [state, draftTokens]
  );

  const activeLocale = useMemo(
    () =>
      state?.locales.find((l) => l.code === activeLocaleCode) ??
      state?.locales[0] ?? {
        code: "en",
        label: "English (en)",
        dir: "ltr" as const,
        selectors: [":lang(en)"],
        fonts: [],
        samples: {
          heading: "Preview",
          body: "Token preview",
          meta: "",
        },
      },
    [state, activeLocaleCode]
  );

  const liveContrastAudit = useMemo(() => {
    if (!state) return null;
    return evaluateContrastAudit({
      tokens: activeTokens,
      rules: state.contrastRules,
      theme: activeTheme,
      roles: state.roles,
      localeConfig: {
        code: activeLocale.code,
        label: activeLocale.label,
        dir: activeLocale.dir,
        sampleHeading: activeLocale.samples.heading,
        sampleBody: activeLocale.samples.body,
        sampleMeta: activeLocale.samples.meta,
        sampleBidiFragment: activeLocale.samples.bidiFragment,
      },
    });
  }, [state, activeTokens, activeTheme, activeLocale]);

  // Dynamic schema-driven tabs based on discovered token categories
  const availableTabs = useMemo(() => {
    if (!state) return [];
    const defs = state.definitions;
    const tabs: Array<{ id: string; label: string; defs: TokenDefinition[] }> = [];
    const colors = defs.filter((d) => d.category === "color");
    const typo = defs.filter((d) => d.category === "typography");
    const spacing = defs.filter((d) => d.category === "spacing" || d.category === "radius");
    const custom = defs.filter((d) => d.category === "custom");

    if (colors.length > 0) tabs.push({ id: "colors", label: `Colors (${colors.length})`, defs: colors });
    if (typo.length > 0) tabs.push({ id: "typography", label: `Typography (${typo.length})`, defs: typo });
    if (spacing.length > 0) tabs.push({ id: "spacing", label: `Spacing & Radii (${spacing.length})`, defs: spacing });
    if (custom.length > 0) tabs.push({ id: "custom", label: `Other (${custom.length})`, defs: custom });
    return tabs;
  }, [state]);

  const paletteSwatches = useMemo(() => {
    if (!state) return [];
    return state.definitions
      .filter((d) => d.valueType === "color" && activeTokens[d.id])
      .map((d) => ({ id: d.id, value: activeTokens[d.id]! }));
  }, [state, activeTokens]);

  const updateToken = (tokenId: string, value: string) => {
    commitDraft((prev) => {
      const targetScope = resolveTargetScopeForEdit({
        tokenId,
        theme: activeTheme,
        localeCode: activeLocaleCode,
        tokensByScope: prev,
        defById,
      });
      return {
        ...prev,
        [targetScope]: {
          ...(prev[targetScope] ?? {}),
          [tokenId]: value,
        },
      };
    });
  };

  const handleSave = async () => {
    if (!state) return;
    setSaving(true);
    try {
      const updates = buildScopedUpdatesFromSnapshot(draftTokens);

      const res = await fetch("/api/studio/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates, syncDocs }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        writtenFiles?: string[];
        state?: StudioStateResponse;
        error?: string;
      };
      if (data.ok && data.state) {
        setState(data.state);
        setDraftTokens(data.state.tokensByScope);
        setPast([]);
        setFuture([]);
        setStatusMsg(
          data.writtenFiles?.length
            ? `Saved ${data.writtenFiles.join(", ")}`
            : "No disk changes"
        );
      } else {
        setStatusMsg(data.error ?? "Save failed");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (mode: "disk" | "initial") => {
    const res = await fetch("/api/studio/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const data = (await res.json()) as { state?: StudioStateResponse };
    if (data.state) {
      setState(data.state);
      setDraftTokens(data.state.tokensByScope);
      setPast([]);
      setFuture([]);
      setStatusMsg(mode === "initial" ? "Restored launch snapshot" : "Reloaded from disk");
    }
  };

  const handleInferRoles = async () => {
    const res = await fetch("/api/studio/infer-roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apply: true }),
    });
    const data = (await res.json()) as {
      roles?: Record<string, string>;
      state?: StudioStateResponse;
    };
    if (data.state) {
      setState(data.state);
      setStatusMsg(
        `Inferred ${Object.keys(data.roles ?? {}).length} semantic roles for preview & audit`
      );
    }
  };

  if (!state) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Loading CSS Token Studio...
      </div>
    );
  }

  const contrastBackground =
    (state.roles.canvas ? activeTokens[state.roles.canvas] : undefined) ??
    (activeTheme === "dark" ? "#0f1115" : "#ffffff");

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/80 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
            TS
          </div>
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span>{state.name}</span>
              {hasUnsavedChanges && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                  Unsaved
                </span>
              )}
            </div>
            <div className="font-mono text-[11px] text-zinc-400">{state.sourceFile}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Theme Switcher */}
          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs">
            <Sun className="h-3.5 w-3.5 text-amber-300" />
            <Switch.Root
              checked={activeTheme === "dark"}
              onCheckedChange={(checked) => setActiveTheme(checked ? "dark" : "light")}
              aria-label="Toggle dark theme"
              className="relative h-4 w-7 rounded-full bg-zinc-700 transition-colors data-[state=checked]:bg-indigo-600"
            >
              <Switch.Thumb className="block h-3 w-3 translate-x-0.5 rounded-full bg-white transition-transform data-[state=checked]:translate-x-3.5" />
            </Switch.Root>
            <Moon className="h-3.5 w-3.5 text-indigo-300" />
          </div>

          {/* Conditional Locale Switcher (hidden if locales.length <= 1) */}
          {state.locales.length > 1 && (
            <Select.Root value={activeLocaleCode} onValueChange={setActiveLocaleCode}>
              <Select.Trigger
                aria-label="Preview locale"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-zinc-700"
              >
                <Select.Value />
                <Select.Icon>
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                </Select.Icon>
              </Select.Trigger>
              <Select.Portal>
                <Select.Content className="ts-select-content z-50 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 p-1 shadow-xl">
                  <Select.Viewport>
                    {state.locales.map((loc) => (
                      <Select.Item
                        key={loc.code}
                        value={loc.code}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-zinc-200 outline-none data-[highlighted]:bg-zinc-800"
                      >
                        <Select.ItemText>{loc.label}</Select.ItemText>
                        <Select.ItemIndicator>
                          <Check className="h-3.5 w-3.5 text-indigo-400" />
                        </Select.ItemIndicator>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          )}

          <button
            type="button"
            onClick={() => void handleInferRoles()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            title="Auto-infer semantic roles from token names and luminance"
          >
            <Wand2 className="h-3.5 w-3.5 text-indigo-400" />
            Infer Roles
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            AI Review
          </button>

          <button
            type="button"
            onClick={() => setPatchOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Patch
          </button>

          <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={past.length === 0}
              className="rounded-md p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
              title="Undo (Ctrl/Cmd+Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={future.length === 0}
              className="rounded-md p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
              title="Redo (Ctrl/Cmd+Shift+Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleReset("disk")}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            title="Reload from disk"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          {state.docSyncAvailable && (
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <input
                type="checkbox"
                checked={syncDocs}
                onChange={(e) => setSyncDocs(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900"
              />
              Sync Docs
            </label>
          )}

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !hasUnsavedChanges}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-45"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save to Disk"}
          </button>
        </div>
      </header>

      {statusMsg && (
        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/40 px-4 py-1 text-[11px] text-zinc-300">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-zinc-500 hover:text-zinc-300"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left: Dynamic Schema-Driven Token Editor */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/50 lg:col-span-5">
          {availableTabs.length > 0 ? (
            <Tabs.Root
              defaultValue={availableTabs[0]!.id}
              className="flex min-h-0 flex-1 flex-col"
            >
              <Tabs.List className="flex gap-1 border-b border-zinc-800 px-3 py-2">
                {availableTabs.map((tab) => (
                  <Tabs.Trigger
                    key={tab.id}
                    value={tab.id}
                    className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200 data-[state=active]:bg-zinc-800 data-[state=active]:text-zinc-100"
                  >
                    {tab.label}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>

              {availableTabs.map((tab) => {
                const byGroup = new Map<string, TokenDefinition[]>();
                for (const def of tab.defs) {
                  const list = byGroup.get(def.group) ?? [];
                  list.push(def);
                  byGroup.set(def.group, list);
                }
                return (
                  <Tabs.Content
                    key={tab.id}
                    value={tab.id}
                    className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3"
                  >
                    {Array.from(byGroup.entries()).map(([groupId, defs]) => {
                      const dotColor =
                        groupId === "surfaces"
                          ? "bg-sky-400"
                          : groupId === "borders"
                            ? "bg-zinc-400"
                            : groupId === "ink"
                              ? "bg-amber-300"
                              : groupId === "brand"
                                ? "bg-indigo-400"
                                : groupId === "status"
                                  ? "bg-emerald-400"
                                  : groupId === "geospatial"
                                    ? "bg-rose-400"
                                    : groupId === "typography"
                                      ? "bg-violet-400"
                                      : "bg-cyan-400";
                      return (
                        <section
                          key={groupId}
                          className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/70 shadow-sm"
                        >
                          <header className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/90 px-3.5 py-2">
                            <div className="flex items-center gap-2">
                              <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-200">
                                {state.groups[groupId]?.label ?? groupId}
                              </h3>
                            </div>
                            <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                              {defs.length}
                            </span>
                          </header>

                          <div className="divide-y divide-zinc-800/60">
                            {defs.map((def) => {
                              const val = activeTokens[def.id] ?? "";
                              const isDirty = val !== (diskTokens[def.id] ?? "");
                              const isColor = def.valueType === "color";
                              return (
                                <div
                                  key={def.id}
                                  className="px-3.5 py-2.5 transition-colors hover:bg-zinc-900/40"
                                >
                                  <div className="flex w-full items-center justify-between gap-3">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                                        <span className="truncate">{def.label}</span>
                                        {isDirty && (
                                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                        )}
                                      </div>
                                      <div className="truncate font-mono text-[10px] text-zinc-500">
                                        {def.id}
                                      </div>
                                    </div>

                                    {isColor && (
                                      <ColorPickerPopover
                                        tokenId={def.id}
                                        label={def.label}
                                        value={val}
                                        onChange={(next) => updateToken(def.id, next)}
                                        onOpenChange={(isOpen) =>
                                          setActivePopoverToken((curr) =>
                                            isOpen ? def.id : curr === def.id ? null : curr
                                          )
                                        }
                                        contrastPair={
                                          def.id === state.roles.canvas
                                            ? undefined
                                            : { label: "Canvas", otherValue: contrastBackground }
                                        }
                                        paletteSwatches={paletteSwatches}
                                      />
                                    )}
                                  </div>

                                  {!isColor && (
                                    def.category === "typography" ? (
                                      <TypographyTokenControl
                                        def={def}
                                        value={val}
                                        onChange={(next) => updateToken(def.id, next)}
                                      />
                                    ) : def.category === "spacing" || def.category === "radius" ? (
                                      <DimensionTokenControl
                                        def={def}
                                        value={val}
                                        onChange={(next) => updateToken(def.id, next)}
                                      />
                                    ) : (
                                      <input
                                        type="text"
                                        value={val}
                                        onChange={(e) => updateToken(def.id, e.target.value)}
                                        aria-label={def.label}
                                        className="mt-2 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                                      />
                                    )
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                  </Tabs.Content>
                );
              })}
            </Tabs.Root>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-zinc-500">
              No tokens discovered in {state.sourceFile}.
            </div>
          )}
        </section>

        {/* Right: Isolated Sandboxed Preview + Contrast Summary */}
        <section className="flex min-h-0 flex-col gap-3 lg:col-span-7">
          <div className="min-h-0 flex-1">
            <PreviewCanvas
              state={state}
              activeTheme={activeTheme}
              activeLocale={activeLocale}
              activeTokens={activeTokens}
              definitions={state.definitions}
              disablePointerEvents={activePopoverToken !== null}
            />
          </div>

          {/* Compact WCAG 2.1 Audit Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-zinc-200">
                WCAG 2.1 ({activeTheme})
              </span>
              <span className="text-emerald-400">
                {(liveContrastAudit ?? state.contrastAudit[activeTheme]).passCount} passing
              </span>
              {(liveContrastAudit ?? state.contrastAudit[activeTheme]).failCount > 0 && (
                <span className="text-rose-400">
                  {(liveContrastAudit ?? state.contrastAudit[activeTheme]).failCount} failing
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleReset("initial")}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              <Download className="h-3 w-3" />
              Restore Launch Snapshot
            </button>
          </div>
        </section>
      </main>

      <ExportReviewDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        state={state}
        activeTheme={activeTheme}
        activeLocale={activeLocale}
        draftTokensByScope={draftTokens}
      />

      <ImportPatchDialog
        open={patchOpen}
        onOpenChange={setPatchOpen}
        currentTokens={activeTokens}
        onApplyPatch={(tokens, target) => {
          const patchTheme = target?.theme ?? activeTheme;
          const patchLocale = target?.locale ?? activeLocaleCode;
          commitDraft((prev) => {
            const next: ScopedTokenSnapshot = { ...prev };
            for (const [tokenId, val] of Object.entries(tokens)) {
              const targetScope = resolveTargetScopeForEdit({
                tokenId,
                theme: patchTheme,
                localeCode: patchLocale,
                tokensByScope: next,
                defById,
              });
              next[targetScope] = {
                ...(next[targetScope] ?? {}),
                [tokenId]: val,
              };
            }
            return next;
          });
          setStatusMsg(`Applied ${Object.keys(tokens).length} patched tokens to draft`);
        }}
      />
    </div>
  );
};
