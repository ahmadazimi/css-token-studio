import {
  clampChroma,
  formatCss,
  formatHex,
  formatHex8,
  formatHsl,
  formatRgb,
  inGamut,
  modeHsl,
  modeOklch,
  modeRgb,
  parse,
  useMode,
  type Color,
  type Hsl,
  type Oklch,
  type Rgb,
} from "culori/fn";

const toRgb = useMode(modeRgb);
const toOklch = useMode(modeOklch);
const toHsl = useMode<Hsl>(modeHsl);
const inSrgbGamut = inGamut("rgb");

export type ColorFormat = "hex" | "oklch" | "hsl" | "rgb";

export interface ParsedColorInfo {
  original: string;
  format: ColorFormat;
  hex: string;
  alpha: number;
  inSrgbGamut: boolean;
  rgb: { r: number; g: number; b: number };
  oklch: { l: number; c: number; h: number };
  hsl: { h: number; s: number; l: number };
}

export function detectColorFormat(input: string): ColorFormat {
  const trimmed = input.trim().toLowerCase();
  if (trimmed.startsWith("oklch(")) return "oklch";
  if (trimmed.startsWith("hsl(") || trimmed.startsWith("hsla(")) return "hsl";
  if (trimmed.startsWith("rgb(") || trimmed.startsWith("rgba(")) return "rgb";
  return "hex";
}

export function isValidCssColor(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  // Reject bare CSS keywords that are not concrete token colors unless hex/func
  if (
    !/^(#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\()/i.test(
      trimmed
    )
  ) {
    return false;
  }
  return parse(trimmed) !== undefined;
}

export function parseColorInfo(input: string): ParsedColorInfo | null {
  const parsed = parse(input.trim());
  if (!parsed) return null;

  const format = detectColorFormat(input);
  const alpha = typeof parsed.alpha === "number" ? parsed.alpha : 1;
  const gamutOk = inSrgbGamut(parsed);
  const clamped = gamutOk ? parsed : clampChroma(parsed, "oklch");

  const rgb = toRgb(clamped) as Rgb;
  const oklch = toOklch(parsed) as Oklch;
  const hsl = toHsl(clamped);

  const hex =
    alpha < 0.999
      ? formatHex8({ ...rgb, alpha }).toUpperCase()
      : formatHex(rgb).toUpperCase();

  return {
    original: input.trim(),
    format,
    hex,
    alpha,
    inSrgbGamut: gamutOk,
    rgb: {
      r: Math.round((rgb.r ?? 0) * 255),
      g: Math.round((rgb.g ?? 0) * 255),
      b: Math.round((rgb.b ?? 0) * 255),
    },
    oklch: {
      l: Number((oklch.l ?? 0).toFixed(4)),
      c: Number((oklch.c ?? 0).toFixed(4)),
      h: Number((oklch.h ?? 0).toFixed(2)),
    },
    hsl: {
      h: Number((hsl.h ?? 0).toFixed(1)),
      s: Number(((hsl.s ?? 0) * 100).toFixed(1)),
      l: Number(((hsl.l ?? 0) * 100).toFixed(1)),
    },
  };
}

export function formatColorAs(
  input: string | Color,
  targetFormat: ColorFormat
): string | null {
  const color = typeof input === "string" ? parse(input.trim()) : input;
  if (!color) return null;

  const alpha = typeof color.alpha === "number" ? color.alpha : 1;
  if (targetFormat === "oklch") {
    const ok = toOklch(color) as Oklch;
    const lPct = `${((ok.l ?? 0) * 100).toFixed(2).replace(/\.?0+$/, "")}%`;
    const cVal = (ok.c ?? 0).toFixed(4).replace(/\.?0+$/, "") || "0";
    const hVal = Number.isFinite(ok.h)
      ? (ok.h ?? 0).toFixed(2).replace(/\.?0+$/, "")
      : "0";
    if (alpha < 0.999) {
      const aVal = alpha.toFixed(3).replace(/\.?0+$/, "");
      return `oklch(${lPct} ${cVal} ${hVal} / ${aVal})`;
    }
    return `oklch(${lPct} ${cVal} ${hVal})`;
  }

  const clamped = inSrgbGamut(color) ? color : clampChroma(color, "oklch");
  if (targetFormat === "hsl") {
    return formatHsl(clamped);
  }
  if (targetFormat === "rgb") {
    return formatRgb(clamped);
  }
  if (alpha < 0.999) {
    return formatHex8({ ...toRgb(clamped), alpha }).toUpperCase();
  }
  return formatHex(clamped).toUpperCase();
}

export function oklchToCss(l: number, c: number, h: number, alpha = 1): string {
  const color: Oklch = {
    mode: "oklch",
    l: Math.max(0, Math.min(1, l)),
    c: Math.max(0, Math.min(0.4, c)),
    h: ((h % 360) + 360) % 360,
    ...(alpha < 0.999 ? { alpha: Math.max(0, Math.min(1, alpha)) } : {}),
  };
  return formatCss(color);
}

function linearizeSrgb(channel: number): number {
  const c = Math.max(0, Math.min(1, channel));
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function computeWcagLuminance(input: string): number | null {
  const parsed = parse(input.trim());
  if (!parsed) return null;
  const clamped = inSrgbGamut(parsed) ? parsed : clampChroma(parsed, "oklch");
  const rgb = toRgb(clamped) as Rgb;
  return (
    0.2126 * linearizeSrgb(rgb.r) +
    0.7152 * linearizeSrgb(rgb.g) +
    0.0722 * linearizeSrgb(rgb.b)
  );
}

export interface HsvColor {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

export function rgbToHsv(r255: number, g255: number, b255: number): HsvColor {
  const r = Math.max(0, Math.min(1, r255 / 255));
  const g = Math.max(0, Math.min(1, g255 / 255));
  const b = Math.max(0, Math.min(1, b255 / 255));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

export function hsvToCss(h: number, s: number, v: number, alpha = 1): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const color: Rgb = {
    mode: "rgb",
    r: r + m,
    g: g + m,
    b: b + m,
    ...(alpha < 0.999 ? { alpha: Math.max(0, Math.min(1, alpha)) } : {}),
  };
  return formatCss(color);
}

export function computeWcagContrast(fg: string, bg: string): number | null {
  const l1 = computeWcagLuminance(fg);
  const l2 = computeWcagLuminance(bg);
  if (l1 === null || l2 === null) return null;
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
