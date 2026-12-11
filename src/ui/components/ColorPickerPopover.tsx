import React, { useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Slider from "@radix-ui/react-slider";
import { Pipette, AlertTriangle, CheckCircle2, X } from "lucide-react";
import {
  computeWcagContrast,
  detectColorFormat,
  formatColorAs,
  hsvToCss,
  oklchToCss,
  parseColorInfo,
  rgbToHsv,
  type ColorFormat,
} from "../../core/color";

interface ColorPickerPopoverProps {
  tokenId: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  onOpenChange?: (open: boolean) => void;
  contrastPair?: {
    label: string;
    otherValue: string;
  };
  paletteSwatches: Array<{ id: string; value: string }>;
}

interface EyeDropperResult {
  sRGBHex: string;
}

interface EyeDropperConstructor {
  new (): { open: () => Promise<EyeDropperResult> };
}

export const ColorPickerPopover: React.FC<ColorPickerPopoverProps> = ({
  tokenId,
  label,
  value,
  onChange,
  onOpenChange,
  contrastPair,
  paletteSwatches,
}) => {
  const originalFormat = useMemo(() => detectColorFormat(value), [value]);
  const [viewFormat, setViewFormat] = useState<ColorFormat>(originalFormat);
  const [open, setOpen] = useState(false);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const pinnedHueRef = useRef<number | null>(null);
  const pinnedHsvHueRef = useRef<number | null>(null);

  const setOpenState = (nextOpen: boolean) => {
    setOpen(nextOpen);
    onOpenChange?.(nextOpen);
    if (!nextOpen) {
      setTextDraft(null);
      draggingRef.current = false;
      pinnedHueRef.current = null;
      pinnedHsvHueRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleWindowBlur = () => {
      if (draggingRef.current) return;
      setOpenState(false);
    };
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, [open]);

  const info = useMemo(() => parseColorInfo(value), [value]);
  const [textDraft, setTextDraft] = useState<string | null>(null);

  const contrastRatio = useMemo(() => {
    if (!contrastPair?.otherValue) return null;
    return computeWcagContrast(value, contrastPair.otherValue);
  }, [value, contrastPair]);

  const displayedInFormat = useMemo(() => {
    if (!info) return value;
    return formatColorAs(value, viewFormat) ?? value;
  }, [info, value, viewFormat]);

  const emitColor = (nextCssColor: string) => {
    const formatted = formatColorAs(nextCssColor, originalFormat);
    onChange(formatted ?? nextCssColor);
  };

  const l = info?.oklch.l ?? 0.5;
  const c = info?.oklch.c ?? 0.1;
  const h =
    pinnedHueRef.current !== null
      ? pinnedHueRef.current
      : info && info.oklch.c > 0.002
        ? info.oklch.h
        : 240;
  const alpha = info?.alpha ?? 1;

  const hsv = useMemo(() => {
    if (!info) return { h: 240, s: 0.5, v: 0.5 };
    return rgbToHsv(info.rgb.r, info.rgb.g, info.rgb.b);
  }, [info]);

  const hsvHue =
    pinnedHsvHueRef.current !== null
      ? pinnedHsvHueRef.current
      : hsv.s > 0.005 && hsv.v > 0.005
        ? hsv.h
        : 240;

  const handleOklchChange = (nextL: number, nextC: number, nextH: number, nextAlpha: number) => {
    pinnedHueRef.current = nextH;
    pinnedHsvHueRef.current = null;
    emitColor(oklchToCss(nextL, nextC, nextH, nextAlpha));
  };

  const handleAreaPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = areaRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    // Standard 2D HSV square: X = Saturation (0..1), Y = Value (1..0) — 100% in-gamut, 1:1 cursor tracking
    const activeHsvHue = pinnedHsvHueRef.current ?? hsvHue;
    pinnedHueRef.current = null;
    emitColor(hsvToCss(activeHsvHue, x, 1 - y, alpha));
  };

  const handleEyeDropper = async () => {
    const EyeDropperApi = (window as unknown as { EyeDropper?: EyeDropperConstructor })
      .EyeDropper;
    if (!EyeDropperApi) return;
    try {
      const result = await new EyeDropperApi().open();
      pinnedHueRef.current = null;
      pinnedHsvHueRef.current = null;
      emitColor(result.sRGBHex);
    } catch {
      // User cancelled EyeDropper
    }
  };

  const supportsEyeDropper =
    typeof window !== "undefined" && "EyeDropper" in window;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen) => {
        setOpenState(nextOpen);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          className="group flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-start text-xs transition-colors hover:border-zinc-700 focus-visible:outline-2 focus-visible:outline-indigo-500"
          aria-label={`Edit color for ${label} (${tokenId})`}
        >
          <span
            className="ts-swatch h-5 w-5 shrink-0 rounded border border-white/15 shadow-inner"
            style={{ backgroundColor: value }}
          />
          <span className="font-mono text-zinc-200">{value}</span>
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          collisionPadding={16}
          align="start"
          className="ts-popover-content z-50 w-80 rounded-xl border border-zinc-800 bg-zinc-900 p-3.5 text-zinc-100 shadow-2xl outline-none"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-zinc-100">{label}</div>
              <div className="truncate font-mono text-[11px] text-zinc-400">{tokenId}</div>
            </div>
            <Popover.Close asChild>
              <button
                type="button"
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Close color picker"
              >
                <X className="h-4 w-4" />
              </button>
            </Popover.Close>
          </div>

          {/* 2D HSV Saturation / Value Color Area (1:1 sRGB gamut tracking) */}
          <div
            ref={areaRef}
            onPointerDown={(e) => {
              e.preventDefault();
              draggingRef.current = true;
              pinnedHsvHueRef.current = hsvHue;
              e.currentTarget.setPointerCapture(e.pointerId);
              handleAreaPointer(e);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
                handleAreaPointer(e);
              }
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            onLostPointerCapture={() => {
              draggingRef.current = false;
            }}
            className="ts-swatch relative mb-3 h-36 w-full cursor-crosshair touch-none overflow-hidden rounded-lg border border-zinc-700 select-none"
            style={{
              backgroundColor: `hsl(${hsvHue.toFixed(1)} 100% 50%)`,
              backgroundImage:
                "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
            }}
          >
            <div
              className="ts-swatch pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
              style={{
                left: `${Math.min(100, Math.max(0, hsv.s * 100))}%`,
                top: `${Math.min(100, Math.max(0, (1 - hsv.v) * 100))}%`,
                backgroundColor: value,
              }}
            />
          </div>

          {/* OKLCH Perceptual Sliders */}
          <div className="mb-3 space-y-2.5 text-[11px]">
            <div className="space-y-1">
              <div className="flex justify-between text-zinc-400">
                <span>Hue (H)</span>
                <span className="font-mono text-zinc-200">{h.toFixed(1)}°</span>
              </div>
              <Slider.Root
                min={0}
                max={360}
                step={0.5}
                value={[h]}
                onValueChange={([nextH]) =>
                  handleOklchChange(l, c, nextH ?? h, alpha)
                }
                className="relative flex h-4 w-full touch-none items-center select-none"
              >
                <Slider.Track
                  className="ts-swatch relative h-2 w-full grow rounded-full"
                  style={{
                    background:
                      "linear-gradient(to right, oklch(0.68 0.22 0), oklch(0.68 0.22 60), oklch(0.68 0.22 120), oklch(0.68 0.22 180), oklch(0.68 0.22 240), oklch(0.68 0.22 300), oklch(0.68 0.22 360))",
                  }}
                >
                  <Slider.Range className="absolute h-full rounded-full" />
                </Slider.Track>
                <Slider.Thumb
                  aria-label="OKLCH Hue"
                  className="block h-3.5 w-3.5 rounded-full border border-zinc-900 bg-white shadow focus-visible:outline-2 focus-visible:outline-indigo-400"
                />
              </Slider.Root>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-zinc-400">
                <span>Lightness (L)</span>
                <span className="font-mono text-zinc-200">{(l * 100).toFixed(1)}%</span>
              </div>
              <Slider.Root
                min={0}
                max={1}
                step={0.005}
                value={[l]}
                onValueChange={([nextL]) =>
                  handleOklchChange(nextL ?? l, c, h, alpha)
                }
                className="relative flex h-4 w-full touch-none items-center select-none"
              >
                <Slider.Track className="relative h-1.5 w-full grow rounded-full bg-zinc-800">
                  <Slider.Range className="absolute h-full rounded-full bg-indigo-500" />
                </Slider.Track>
                <Slider.Thumb
                  aria-label="OKLCH Lightness"
                  className="block h-3.5 w-3.5 rounded-full border border-zinc-900 bg-white shadow focus-visible:outline-2 focus-visible:outline-indigo-400"
                />
              </Slider.Root>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-zinc-400">
                <span>Chroma (C)</span>
                <span className="font-mono text-zinc-200">{c.toFixed(3)}</span>
              </div>
              <Slider.Root
                min={0}
                max={0.37}
                step={0.002}
                value={[c]}
                onValueChange={([nextC]) =>
                  handleOklchChange(l, nextC ?? c, h, alpha)
                }
                className="relative flex h-4 w-full touch-none items-center select-none"
              >
                <Slider.Track className="relative h-1.5 w-full grow rounded-full bg-zinc-800">
                  <Slider.Range className="absolute h-full rounded-full bg-indigo-500" />
                </Slider.Track>
                <Slider.Thumb
                  aria-label="OKLCH Chroma"
                  className="block h-3.5 w-3.5 rounded-full border border-zinc-900 bg-white shadow focus-visible:outline-2 focus-visible:outline-indigo-400"
                />
              </Slider.Root>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-zinc-400">
                <span>Alpha</span>
                <span className="font-mono text-zinc-200">{Math.round(alpha * 100)}%</span>
              </div>
              <Slider.Root
                min={0}
                max={1}
                step={0.01}
                value={[alpha]}
                onValueChange={([nextA]) =>
                  handleOklchChange(l, c, h, nextA ?? alpha)
                }
                className="relative flex h-4 w-full touch-none items-center select-none"
              >
                <Slider.Track className="relative h-1.5 w-full grow rounded-full bg-zinc-800">
                  <Slider.Range className="absolute h-full rounded-full bg-indigo-500" />
                </Slider.Track>
                <Slider.Thumb
                  aria-label="Alpha"
                  className="block h-3.5 w-3.5 rounded-full border border-zinc-900 bg-white shadow focus-visible:outline-2 focus-visible:outline-indigo-400"
                />
              </Slider.Root>
            </div>
          </div>

          {/* Format Switcher & Direct Input */}
          <div className="mb-3 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <div className="flex rounded-md bg-zinc-950 p-0.5 text-[10px]">
                {(["hex", "oklch", "hsl", "rgb"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setViewFormat(fmt);
                      setTextDraft(null);
                    }}
                    className={`rounded px-2 py-0.5 font-medium uppercase transition-colors ${
                      viewFormat === fmt
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>

              {supportsEyeDropper && (
                <button
                  type="button"
                  onClick={handleEyeDropper}
                  className="rounded-md border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 hover:bg-zinc-800"
                  title="Pick color from screen"
                  aria-label="Pick color from screen"
                >
                  <Pipette className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <input
              type="text"
              value={textDraft ?? displayedInFormat}
              onChange={(e) => {
                const raw = e.target.value;
                setTextDraft(raw);
                if (parseColorInfo(raw)) {
                  emitColor(raw);
                }
              }}
              onBlur={() => setTextDraft(null)}
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
              aria-label={`Color value in ${viewFormat.toUpperCase()}`}
            />
          </div>

          {/* Gamut & Live WCAG Contrast Badges */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px]">
            {info && !info.inSrgbGamut && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                sRGB Clipped
              </span>
            )}
            {contrastRatio !== null && contrastPair && (
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 ${
                  contrastRatio >= 4.5
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : contrastRatio >= 3.0
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                {contrastRatio.toFixed(2)}:1 vs {contrastPair.label}
              </span>
            )}
          </div>

          {/* Quick-Pick Palette Swatches */}
          {paletteSwatches.length > 0 && (
            <div className="border-t border-zinc-800 pt-2.5">
              <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Project Palette
              </div>
              <div className="flex flex-wrap gap-1.5">
                {paletteSwatches.slice(0, 14).map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => emitColor(swatch.value)}
                    title={`${swatch.id}: ${swatch.value}`}
                    aria-label={`Use ${swatch.id}`}
                    className="ts-swatch h-5 w-5 rounded border border-white/15 transition-transform hover:scale-110"
                    style={{ backgroundColor: swatch.value }}
                  />
                ))}
              </div>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
