import React, { useMemo } from "react";
import * as Select from "@radix-ui/react-select";
import * as Slider from "@radix-ui/react-slider";
import { Check, ChevronDown } from "lucide-react";
import type { TokenDefinition } from "../../core/types";

const SANS_FONT_PRESETS = [
  { label: "Plus Jakarta Sans + Vazirmatn", value: '"Plus Jakarta Sans", "Vazirmatn", system-ui, sans-serif' },
  { label: "Inter + System", value: '"Inter", system-ui, -apple-system, sans-serif' },
  { label: "Vazirmatn (Persian/Arabic)", value: '"Vazirmatn", "Plus Jakarta Sans", system-ui, sans-serif' },
  { label: "IBM Plex Sans + Arabic", value: '"IBM Plex Sans", "IBM Plex Sans Arabic", system-ui, sans-serif' },
  { label: "Geist Sans", value: '"Geist", system-ui, -apple-system, sans-serif' },
  { label: "System UI", value: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif" },
];

const MONO_FONT_PRESETS = [
  { label: "JetBrains Mono", value: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace' },
  { label: "Fira Code", value: '"Fira Code", ui-monospace, SFMono-Regular, monospace' },
  { label: "Geist Mono", value: '"Geist Mono", ui-monospace, SFMono-Regular, monospace' },
  { label: "System Monospace", value: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" },
];

function parseDimension(raw: string, fallbackUnit = "px"): { num: number; unit: string } {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*([a-z%]*)\s*$/i.exec(raw);
  if (!match?.[1]) {
    return { num: 0, unit: fallbackUnit };
  }
  return {
    num: Number.parseFloat(match[1]),
    unit: match[2] || fallbackUnit,
  };
}

interface TokenControlProps {
  def: TokenDefinition;
  value: string;
  onChange: (nextValue: string) => void;
}

export const TypographyTokenControl: React.FC<TokenControlProps> = ({
  def,
  value,
  onChange,
}) => {
  if (def.valueType === "fontFamily") {
    const isMono = def.id.toLowerCase().includes("mono");
    const presets = isMono ? MONO_FONT_PRESETS : SANS_FONT_PRESETS;
    const matchedPreset = presets.find((p) => p.value === value.trim());

    return (
      <div className="mt-2 space-y-2">
        <Select.Root
          value={matchedPreset ? matchedPreset.value : "__custom__"}
          onValueChange={(val) => {
            if (val !== "__custom__") {
              onChange(val);
            }
          }}
        >
          <Select.Trigger
            aria-label={`${def.label} preset`}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-start text-xs text-zinc-200 hover:border-zinc-700"
          >
            <Select.Value />
            <Select.Icon>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Content className="ts-select-content z-50 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 p-1 shadow-xl">
              <Select.Viewport>
                {presets.map((preset) => (
                  <Select.Item
                    key={preset.value}
                    value={preset.value}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-zinc-200 outline-none data-[highlighted]:bg-zinc-800"
                  >
                    <Select.ItemText>{preset.label}</Select.ItemText>
                    <Select.ItemIndicator>
                      <Check className="h-3.5 w-3.5 text-indigo-400" />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
                <Select.Item
                  value="__custom__"
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-zinc-400 outline-none data-[highlighted]:bg-zinc-800"
                >
                  <Select.ItemText>Custom Font Stack...</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-indigo-400" />
                  </Select.ItemIndicator>
                </Select.Item>
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>

        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={def.label}
          placeholder='e.g. "Inter", system-ui, sans-serif'
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
        />
      </div>
    );
  }

  // Leading / Tracking / Numeric typography tokens
  const isTracking = def.id.toLowerCase().includes("tracking");
  const isLeading = def.id.toLowerCase().includes("leading");
  const fallbackUnit = isTracking ? "em" : isLeading ? "" : def.unit ?? "rem";
  const { num, unit } = useMemo(
    () => parseDimension(value, fallbackUnit),
    [value, fallbackUnit]
  );

  const min = isTracking ? -0.05 : isLeading ? 1.0 : 0;
  const max = isTracking ? 0.2 : isLeading ? 2.4 : 4;
  const step = isTracking ? 0.005 : isLeading ? 0.05 : 0.05;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center gap-3">
        <Slider.Root
          min={min}
          max={max}
          step={step}
          value={[Math.max(min, Math.min(max, num))]}
          onValueChange={([next]) => {
            if (next === undefined) return;
            const formatted = Number(next.toFixed(3)).toString();
            onChange(`${formatted}${unit}`);
          }}
          className="relative flex h-5 flex-1 touch-none items-center select-none"
        >
          <Slider.Track className="relative h-1.5 w-full grow rounded-full bg-zinc-800">
            <Slider.Range className="absolute h-full rounded-full bg-indigo-500" />
          </Slider.Track>
          <Slider.Thumb
            aria-label={def.label}
            className="block h-3.5 w-3.5 rounded-full border border-zinc-900 bg-white shadow focus-visible:outline-2 focus-visible:outline-indigo-400"
          />
        </Slider.Root>

        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${def.label} value`}
          className="w-28 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-end font-mono text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
        />
      </div>
    </div>
  );
};

export const DimensionTokenControl: React.FC<TokenControlProps> = ({
  def,
  value,
  onChange,
}) => {
  const isRadius = def.category === "radius" || def.id.toLowerCase().includes("radius");
  const { num, unit } = useMemo(
    () => parseDimension(value, def.unit ?? "rem"),
    [value, def.unit]
  );

  const isPx = unit === "px";
  const max = isPx ? (isRadius ? 32 : 64) : isRadius ? 2 : 4;
  const step = isPx ? 1 : 0.0625;

  const formatVal = (n: number, u: string) =>
    `${Number(n.toFixed(4)).toString()}${u}`;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center gap-3">
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center border border-indigo-400/50 bg-indigo-500/15"
          style={
            isRadius
              ? { borderRadius: value || "0px" }
              : undefined
          }
          title={`Preview: ${value}`}
        >
          {!isRadius && (
            <div
              className="h-2 bg-indigo-400"
              style={{ width: `min(100%, ${value || "4px"})` }}
            />
          )}
        </div>

        <Slider.Root
          min={0}
          max={max}
          step={step}
          value={[Math.max(0, Math.min(max, num))]}
          onValueChange={([next]) => {
            if (next !== undefined) {
              onChange(formatVal(next, unit));
            }
          }}
          className="relative flex h-5 flex-1 touch-none items-center select-none"
        >
          <Slider.Track className="relative h-1.5 w-full grow rounded-full bg-zinc-800">
            <Slider.Range className="absolute h-full rounded-full bg-indigo-500" />
          </Slider.Track>
          <Slider.Thumb
            aria-label={def.label}
            className="block h-3.5 w-3.5 rounded-full border border-zinc-900 bg-white shadow focus-visible:outline-2 focus-visible:outline-indigo-400"
          />
        </Slider.Root>

        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${def.label} value`}
          className="w-24 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-end font-mono text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
        />

        <div className="flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[10px]">
          {(["rem", "px"] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => {
                if (unit === u) return;
                const converted = u === "px" ? Math.round(num * 16) : Number((num / 16).toFixed(4));
                onChange(formatVal(converted, u));
              }}
              className={`rounded px-1.5 py-0.5 font-mono uppercase ${
                unit === u ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {u}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
