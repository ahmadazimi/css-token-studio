import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, FileDown, Upload, X } from "lucide-react";
import type { ResolvedLocale } from "../../core/locale";
import type { ScopedTokenSnapshot, ThemeMode, TokenMap } from "../../core/types";
import type { StudioStateResponse } from "../types";

interface ExportReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: StudioStateResponse;
  activeTheme: ThemeMode;
  activeLocale: ResolvedLocale;
  draftTokensByScope: ScopedTokenSnapshot;
}

export const ExportReviewDialog: React.FC<ExportReviewDialogProps> = ({
  open,
  onOpenChange,
  state,
  activeTheme,
  activeLocale,
  draftTokensByScope,
}) => {
  const [presetId, setPresetId] = useState(state.aiReview.presets[0]?.id ?? "brand-hierarchy");
  const [exportMode, setExportMode] = useState<"diff" | "full">("diff");
  const [markdown, setMarkdown] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const generateBundle = async (nextPresetId = presetId, nextMode = exportMode) => {
    setLoading(true);
    try {
      const res = await fetch("/api/studio/export-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: activeTheme,
          localeCode: activeLocale.code,
          presetId: nextPresetId,
          exportMode: nextMode,
          tokensByScope: draftTokensByScope,
        }),
      });
      const data = (await res.json()) as { markdown?: string };
      setMarkdown(data.markdown ?? "");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!markdown) return;
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) void generateBundle();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ts-dialog-overlay fixed inset-0 z-50 bg-black/60 backdrop-blur-xs" />
        <Dialog.Content className="ts-dialog-content fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[min(720px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-zinc-100 shadow-2xl outline-none">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <Dialog.Title className="text-base font-semibold">
                AI Agent Review Export
              </Dialog.Title>
              <Dialog.Description className="text-xs text-zinc-400">
                Context-aware Markdown bundle with WCAG 2.1 contrast table and JSON Patch schema.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Close export dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            {state.aiReview.presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setPresetId(preset.id);
                  void generateBundle(preset.id, exportMode);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  presetId === preset.id
                    ? "border-indigo-500 bg-indigo-500/15 text-indigo-300"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {preset.label}
              </button>
            ))}

            <div className="ms-auto flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
              {(["diff", "full"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setExportMode(m);
                    void generateBundle(presetId, m);
                  }}
                  className={`rounded-md px-2.5 py-1 capitalize ${
                    exportMode === m
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {m === "diff" ? "Diff Only" : "Full Snapshot"}
                </button>
              ))}
            </div>
          </div>

          <textarea
            readOnly
            value={loading ? "Generating bundle..." : markdown}
            className="min-h-64 flex-1 resize-none rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:outline-none"
          />

          <div className="mt-4 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Close
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!markdown}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy Markdown"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

interface ImportPatchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentTokens: TokenMap;
  onApplyPatch: (
    tokens: TokenMap,
    target?: { theme?: ThemeMode; locale?: string }
  ) => void;
}

export const ImportPatchDialog: React.FC<ImportPatchDialogProps> = ({
  open,
  onOpenChange,
  currentTokens,
  onApplyPatch,
}) => {
  const [rawInput, setRawInput] = useState("");
  const [parsedTokens, setParsedTokens] = useState<TokenMap | null>(null);
  const [parsedTarget, setParsedTarget] = useState<{
    theme?: ThemeMode;
    locale?: string;
  }>({});
  const [errors, setErrors] = useState<string[]>([]);

  const handleValidate = async (value: string) => {
    setRawInput(value);
    if (!value.trim()) {
      setParsedTokens(null);
      setParsedTarget({});
      setErrors([]);
      return;
    }
    const res = await fetch("/api/studio/parse-patch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawInput: value }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      tokens?: TokenMap;
      targetTheme?: ThemeMode;
      targetLocale?: string;
      errors?: string[];
    };
    if (data.ok && data.tokens) {
      setParsedTokens(data.tokens);
      setParsedTarget({
        theme: data.targetTheme,
        locale: data.targetLocale,
      });
      setErrors([]);
    } else {
      setParsedTokens(null);
      setParsedTarget({});
      setErrors(data.errors ?? ["Invalid patch format."]);
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setRawInput("");
          setParsedTokens(null);
          setParsedTarget({});
          setErrors([]);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ts-dialog-overlay fixed inset-0 z-50 bg-black/60 backdrop-blur-xs" />
        <Dialog.Content className="ts-dialog-content fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[min(640px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-zinc-100 shadow-2xl outline-none">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
                <Upload className="h-4 w-4 text-indigo-400" />
                Import AI Agent Patch
              </Dialog.Title>
              <Dialog.Description className="text-xs text-zinc-400">
                Paste JSON patch or `--token -&gt; value` lines to preview changes before applying.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Close patch dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <textarea
            value={rawInput}
            onChange={(e) => void handleValidate(e.target.value)}
            placeholder={'{\n  "tokens": {\n    "--ds-brand-primary": "#4338CA"\n  }\n}'}
            className="mb-3 h-40 resize-none rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
          />

          {errors.length > 0 && (
            <div className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {errors.map((err) => (
                <div key={err}>{err}</div>
              ))}
            </div>
          )}

          {parsedTokens && (
            <div className="mb-3 max-h-40 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs">
              <div className="mb-2 font-medium text-emerald-400">
                Preview ({Object.keys(parsedTokens).length} tokens)
              </div>
              <div className="space-y-1 font-mono">
                {Object.entries(parsedTokens).map(([k, after]) => (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <span className="truncate text-zinc-300">{k}</span>
                    <span className="text-zinc-400">
                      {currentTokens[k] ?? "(unset)"} →{" "}
                      <span className="text-emerald-300">{after}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={!parsedTokens}
              onClick={() => {
                if (!parsedTokens) return;
                onApplyPatch(parsedTokens, parsedTarget);
                onOpenChange(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <FileDown className="h-3.5 w-3.5" />
              Apply to Draft
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
