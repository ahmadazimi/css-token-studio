import React, { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Layers, Monitor } from "lucide-react";
import type { ResolvedLocale } from "../../core/locale";
import type { ThemeMode, TokenDefinition, TokenMap } from "../../core/types";
import type { StudioStateResponse } from "../types";

interface PreviewCanvasProps {
  state: StudioStateResponse;
  activeTheme: ThemeMode;
  activeLocale: ResolvedLocale;
  activeTokens: TokenMap;
  definitions: TokenDefinition[];
  disablePointerEvents?: boolean;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const PRESET_FONT_STYLESHEETS: Array<{ match: RegExp; url: string }> = [
  {
    match: /"Inter"|'Inter'|\bInter\b/i,
    url: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
  },
  {
    match: /IBM Plex Sans/i,
    url: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap",
  },
  {
    match: /Vazirmatn/i,
    url: "https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700&display=swap",
  },
  {
    match: /Plus Jakarta Sans/i,
    url: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap",
  },
  {
    match: /JetBrains Mono/i,
    url: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&display=swap",
  },
  {
    match: /Fira Code/i,
    url: "https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600&display=swap",
  },
];

function collectFontUrls(
  previewFonts: string[],
  localeFonts: string[],
  tokens: TokenMap
): string[] {
  const fontValueText = Object.entries(tokens)
    .filter(([k]) => k.includes("font"))
    .map(([, val]) => val)
    .join(" ");

  const autoFonts = PRESET_FONT_STYLESHEETS.filter((entry) =>
    entry.match.test(fontValueText)
  ).map((entry) => entry.url);

  return Array.from(
    new Set([...previewFonts, ...localeFonts, ...autoFonts].filter(Boolean))
  );
}

export function sanitizePreviewTokenValue(
  key: string,
  val: string,
  tokens: TokenMap
): string {
  if (!key.includes("font")) return val;
  // In Next.js (`next/font`), CSS often has `var(--font-vazirmatn), "Vazirmatn", sans-serif`.
  // Inside a standalone iframe where `--font-vazirmatn` is undefined, CSS invalidates the ENTIRE
  // font-family declaration (IACVT) and falls back to the OS font! Strip unresolved var(--...) entries.
  const cleaned = val
    .replace(/var\(\s*(--[a-z0-9-]+)\s*\)\s*,?\s*/gi, (match, refName: string) =>
      Object.prototype.hasOwnProperty.call(tokens, refName) ? match : ""
    )
    .replace(/^\s*,\s*|\s*,\s*$/g, "")
    .trim();
  return cleaned || val;
}

export function buildIframeSrcDoc(params: {
  state: StudioStateResponse;
  activeTheme: ThemeMode;
  activeLocale: ResolvedLocale;
  activeTokens: TokenMap;
  definitions: TokenDefinition[];
}): string {
  const { state, activeTheme, activeLocale, activeTokens, definitions } = params;
  const { roles, preview } = state;

  const fontLinks = collectFontUrls(preview.fonts, activeLocale.fonts, activeTokens)
    .map((url) => `<link rel="stylesheet" href="${escapeHtml(url)}">`)
    .join("\n");

  const cssVars = Object.entries(activeTokens)
    .map(([k, val]) => `  ${k}: ${sanitizePreviewTokenValue(k, val, activeTokens)};`)
    .join("\n");

  const v = (roleKey: keyof typeof roles, fallback: string) =>
    roles[roleKey] ? `var(${roles[roleKey]}, ${fallback})` : fallback;

  const spacingTokens = definitions.filter(
    (d) => d.category === "spacing" || d.category === "radius"
  );
  const pureSpacing = definitions.filter((d) => d.category === "spacing");
  const findSpacing = (patterns: RegExp[], fallback: string) => {
    const found = pureSpacing.find((d) => patterns.some((p) => p.test(d.id)));
    return found ? `var(${found.id}, ${fallback})` : fallback;
  };
  const spacePage = findSpacing([/page/, /container/, /section-gap/, /lg/], "24px");
  const spaceSection = findSpacing([/section-gap/, /section/, /stack/, /md/], "18px");
  const spaceCardInline = findSpacing([/card-inline/, /card/, /surface/, /padding/], "18px");
  const spaceCardBlock = findSpacing([/card-block/, /card/, /surface/, /padding/], "18px");
  const spaceItemGap = findSpacing([/item-gap/, /inline-gap/, /gap/, /sm/], "10px");
  const spaceInlineGap = findSpacing([/inline-gap/, /item-gap/, /gap/, /xs/], "8px");
  const controlHeightMd = findSpacing([/control-height-md/, /control-height/], "40px");
  const controlHeightSm = findSpacing([/control-height-sm/], "34px");

  const leadingBodyToken =
    definitions.find(
      (d) => d.category === "typography" && /leading.*body|body.*leading|line-height/i.test(d.id)
    ) ?? definitions.find((d) => d.category === "typography" && /leading/i.test(d.id));
  const leadingHeadingToken = definitions.find(
    (d) => d.category === "typography" && /leading.*heading|heading.*leading/i.test(d.id)
  );
  const trackingBodyToken =
    definitions.find(
      (d) => d.category === "typography" && /tracking.*body|body.*tracking|letter-spacing/i.test(d.id)
    ) ?? definitions.find((d) => d.category === "typography" && /tracking/i.test(d.id));
  const trackingHeadingToken = definitions.find(
    (d) => d.category === "typography" && /tracking.*heading|heading.*tracking/i.test(d.id)
  );

  const bodyLeading = leadingBodyToken
    ? `var(${leadingBodyToken.id}, ${activeLocale.dir === "rtl" ? "1.75" : "1.55"})`
    : activeLocale.dir === "rtl"
      ? "1.75"
      : "1.55";
  const headingLeading = leadingHeadingToken
    ? `var(${leadingHeadingToken.id}, ${activeLocale.dir === "rtl" ? "1.45" : "1.25"})`
    : activeLocale.dir === "rtl"
      ? "1.45"
      : "1.25";
  const bodyTracking = trackingBodyToken
    ? `var(${trackingBodyToken.id}, normal)`
    : activeLocale.dir === "rtl"
      ? "0"
      : "normal";
  const headingTracking = trackingHeadingToken
    ? `var(${trackingHeadingToken.id}, normal)`
    : activeLocale.dir === "rtl"
      ? "0"
      : "-0.015em";

  const isRtl = activeLocale.dir === "rtl";
  const sampleParagraphs = isRtl
    ? [
        "لورم ایپسوم متن ساختگی با تولید سادگی نامفهوم از صنعت چاپ و با استفاده از طراحان گرافیک است. چاپگرها و متون بلکه روزنامه و مجله در ستون و سطرآنچنان که لازم است و برای شرایط فعلی تکنولوژی مورد نیاز و کاربردهای متنوع با هدف بهبود ابزارهای کاربردی می‌باشد.",
        "در متون طولانی فارسی، ارتفاع خط مناسب و حذف فاصله بین حروف (letter-spacing: 0) نقش کلیدی در پیوستگی حروف و خوانایی نقطه‌ها و اعراب دارد. همچنین کنتراست رنگ متن ثانویه روی سطوح روشن و تاریک باید به‌راحتی قابل تشخیص باشد.",
        "برای نمونه، ترکیب داده‌های لاتین مانند ساعت کاری 09:00–22:30 یا آدرس https://example.com/places/104 در دل متن راست‌به‌چپ باید بدون به‌هم‌ریختگی جهت نمایش داده شود.",
      ]
    : [
        "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
        "Long-form reading specimens make it easy to evaluate line-height, paragraph rhythm, font-family legibility, and subtle tonal contrast between primary ink, secondary ink, and muted captions across light and dark surfaces.",
        "Mixed metadata such as coordinates (48.1351° N, 11.5820° E), timestamps, and inline code identifiers (--ds-brand-primary) should sit harmoniously alongside editorial prose.",
      ];

  const baseLang = activeLocale.code.split(/[-_]/)[0]?.toLowerCase() ?? "en";
  const uiCopy =
    baseLang === "fa"
      ? {
          brandPill: "نشان ویژه",
          brandCta: "اقدام اصلی",
          primary: "دکمه اصلی",
          primaryHover: "حالت هاور",
          secondary: "دکمه ثانویه",
          ghost: "دکمه حاشیه‌دار",
          inputPlaceholder: "تست فیلد ورودی، حاشیه و حلقه فوکوس...",
          success: "هم‌اکنون باز · موفق",
          warning: "نزدیک به بسته شدن · هشدار",
          error: "بسته · خطا",
          info: "تاییدشده · اطلاعات",
        }
      : baseLang === "ar"
        ? {
            brandPill: "تمييز العلامة",
            brandCta: "إجراء رئيسي",
            primary: "زر رئيسي",
            primaryHover: "حالة التمرير",
            secondary: "زر ثانوي",
            ghost: "زر بإطار",
            inputPlaceholder: "اختبار حقل الإدخال وحلقة التركيز...",
            success: "مفتوح الآن · نجاح",
            warning: "يغلق قريباً · تنبيه",
            error: "مغلق · خطأ",
            info: "موثّق · معلومات",
          }
        : {
            brandPill: "Accent Highlight",
            brandCta: "Brand CTA",
            primary: "Primary",
            primaryHover: "Primary :hover",
            secondary: "Secondary",
            ghost: "Ghost Outline",
            inputPlaceholder: "Focus ring & border affordance...",
            success: "Open Now · Success",
            warning: "Closing Soon · Warning",
            error: "Closed · Error",
            info: "Verified · Info",
          };

  // Collect extra/unmapped color tokens (e.g. geospatial/map or custom domain tokens) so EVERY color token is visible
  const mappedRoleTokenIds = new Set(Object.values(roles).filter(Boolean));
  const extraColorTokens = definitions.filter(
    (d) => d.valueType === "color" && !mappedRoleTokenIds.has(d.id)
  );

  const customSpecimensCss = preview.specimens
    .map((s) => s.css ?? "")
    .filter(Boolean)
    .join("\n")
    .replace(/<\/style/gi, "<\\/style");

  const customSpecimensHtml = preview.specimens
    .map(
      (s) => `
      <section class="specimen-card">
        <div class="specimen-meta">${escapeHtml(s.title)}${s.description ? ` — ${escapeHtml(s.description)}` : ""}</div>
        <div class="custom-specimen-body">${s.html}</div>
      </section>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="${escapeHtml(activeLocale.code)}" dir="${activeLocale.dir}" data-theme="${activeTheme}">
<head>
<meta charset="UTF-8" />
${fontLinks}
<style>
  :root {
${cssVars}
    color-scheme: ${activeTheme};
  }
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    padding: ${spacePage};
    background: ${v("canvas", activeTheme === "dark" ? "#0f1115" : "#fafafa")};
    color: ${v("ink", activeTheme === "dark" ? "#f4f4f5" : "#18181b")};
    font-family: ${v("fontSans", "system-ui, -apple-system, sans-serif")};
    line-height: ${bodyLeading};
    letter-spacing: ${bodyTracking};
  }
  .stack { display: grid; gap: ${spaceSection}; max-width: 780px; margin-inline: auto; }
  .specimen-card {
    background: ${v("surface", activeTheme === "dark" ? "#181a20" : "#ffffff")};
    border: 1px solid ${v("border", activeTheme === "dark" ? "#27272a" : "#e4e4e7")};
    border-radius: ${v("radiusSurface", "14px")};
    padding-inline: ${spaceCardInline};
    padding-block: ${spaceCardBlock};
  }
  .specimen-subtle {
    background: ${v("surfaceSubtle", activeTheme === "dark" ? "#20232b" : "#f4f4f5")};
    border: 1px solid ${v("border", activeTheme === "dark" ? "#27272a" : "#e4e4e7")};
    border-radius: ${v("radiusControl", "10px")};
    padding-inline: ${spaceCardInline};
    padding-block: ${spaceItemGap};
    margin-top: ${spaceItemGap};
  }
  .specimen-meta {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: ${activeLocale.dir === "rtl" ? "0" : "0.06em"};
    color: ${v("inkMuted", "#71717a")};
    margin-bottom: ${spaceItemGap};
  }
  .h1 { font-size: 24px; font-weight: 700; margin: 0 0 8px; line-height: ${headingLeading}; letter-spacing: ${headingTracking}; }
  .h2 { font-size: 17px; font-weight: 600; margin: 0 0 6px; line-height: ${headingLeading}; letter-spacing: ${headingTracking}; }
  .body { font-size: 14px; color: ${v("inkSecondary", v("ink", "#3f3f46"))}; margin: 0; line-height: ${bodyLeading}; letter-spacing: ${bodyTracking}; }
  .prose-stack { display: grid; gap: ${spaceItemGap}; }
  .prose-stack p { margin: 0; font-size: 14px; color: ${v("ink", "#18181b")}; line-height: ${bodyLeading}; letter-spacing: ${bodyTracking}; }
  .prose-stack p.secondary { color: ${v("inkSecondary", "#52525b")}; }
  .prose-stack p.muted { color: ${v("inkMuted", "#71717a")}; font-size: 13px; }
  .meta-line { font-size: 12px; color: ${v("inkMuted", "#71717a")}; margin-top: 8px; }
  .mono { font-family: ${v("fontMono", "ui-monospace, monospace")}; font-variant-numeric: tabular-nums; font-size: 12px; }
  .bidi-isolate { unicode-bidi: isolate; direction: ltr; display: inline-block; }
  .row { display: flex; flex-wrap: wrap; gap: ${spaceInlineGap}; align-items: center; }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: ${controlHeightMd};
    border-radius: ${v("radiusControl", "10px")};
    padding: 0 16px;
    font-size: 13px;
    font-weight: 600;
    border: 1px solid transparent;
    cursor: pointer;
    font-family: inherit;
    transition: background-color 140ms ease, border-color 140ms ease;
  }
  .btn-sm {
    min-height: ${controlHeightSm};
    padding: 0 12px;
    font-size: 12px;
  }
  .btn-primary {
    background: ${v("primary", "#4f46e5")};
    color: ${v("inkInverse", "#ffffff")};
  }
  .btn-primary:hover, .btn-primary-hover-demo {
    background: ${v("primaryHover", v("primary", "#4338ca"))};
    color: ${v("inkInverse", "#ffffff")};
  }
  .btn-secondary {
    background: ${v("primarySoft", "rgba(79, 70, 229, 0.12)")};
    color: ${v("primary", "#4f46e5")};
    border-color: ${v("border", "#e4e4e7")};
  }
  .btn-secondary:hover {
    border-color: ${v("primary", "#4f46e5")};
  }
  .btn-ghost {
    background: transparent;
    color: ${v("ink", "#18181b")};
    border-color: ${v("borderStrong", "#d4d4d8")};
  }
  .btn-ghost:hover {
    background: ${v("surfaceSubtle", "rgba(0,0,0,0.04)")};
  }
  .input-demo {
    flex: 1;
    min-width: 180px;
    min-height: ${controlHeightMd};
    border-radius: ${v("radiusControl", "10px")};
    border: 1px solid ${v("borderStrong", "#d4d4d8")};
    background: ${v("canvas", "#ffffff")};
    color: ${v("ink", "#18181b")};
    padding: 0 12px;
    font-size: 13px;
    font-family: inherit;
  }
  .input-demo:focus {
    outline: 2px solid ${v("primary", "#4f46e5")};
    outline-offset: 2px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 600;
  }
  .ruler-row { display: grid; grid-template-columns: 180px 1fr auto; align-items: center; gap: 12px; font-size: 12px; padding-block: 5px; }
  .ruler-bar { height: 10px; min-width: 4px; max-width: 100%; background: ${v("primary", "#4f46e5")}; border-radius: 4px; }
  .radius-box { width: 28px; height: 28px; background: ${v("primarySoft", "rgba(79, 70, 229, 0.16)")}; border: 1.5px solid ${v("primary", "#4f46e5")}; }
  .typo-row { display: grid; gap: 4px; padding-block: 8px; border-bottom: 1px solid ${v("border", "#e4e4e7")}; }
  .typo-row:last-child { border-bottom: 0; padding-bottom: 0; }
  .swatch-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: ${spaceItemGap}; }
  .swatch-tile {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: ${v("radiusControl", "10px")};
    border: 1px solid ${v("border", "#e4e4e7")};
    background: ${v("surfaceSubtle", "#f4f4f5")};
  }
  .swatch-chip {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    flex-shrink: 0;
    border: 1px solid rgba(128,128,128,0.25);
  }
  .brand-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: ${spaceItemGap};
    background: ${v("surface", activeTheme === "dark" ? "#181a20" : "#ffffff")};
    border: 1px solid ${v("border", activeTheme === "dark" ? "#27272a" : "#e4e4e7")};
    border-top: 3px solid ${v("primary", "#4f46e5")};
    border-radius: ${v("radiusSurface", "14px")};
    padding-inline: ${spaceCardInline};
    padding-block: ${spaceCardBlock};
  }
  .brand-identity { display: flex; align-items: center; gap: 12px; }
  .brand-logo {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: ${v("radiusControl", "10px")};
    background: ${v("primary", "#4f46e5")};
    color: ${v("inkInverse", "#ffffff")};
    font-weight: 700;
    font-size: 15px;
    letter-spacing: -0.02em;
  }
  .brand-logo-dot {
    position: absolute;
    inset-block-start: -3px;
    inset-inline-end: -3px;
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: ${v("accent", "#f59e0b")};
    border: 2px solid ${v("surface", "#ffffff")};
  }
  .brand-title { font-size: 15px; font-weight: 700; margin: 0; color: ${v("ink", "#18181b")}; }
  .brand-subtitle { font-size: 11px; color: ${v("inkMuted", "#71717a")}; margin: 2px 0 0; }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 600;
    background: ${v("accentSoft", "rgba(245, 158, 11, 0.14)")};
    color: ${v("accent", "#d97706")};
  }
  ${customSpecimensCss}
</style>
</head>
<body>
  <div class="stack">
    <header class="brand-header">
      <div class="brand-identity">
        <div class="brand-logo" aria-hidden="true">
          ${escapeHtml((state.name.trim()[0] ?? "B").toUpperCase())}
          <span class="brand-logo-dot"></span>
        </div>
        <div>
          <div class="brand-title">${escapeHtml(state.name)}</div>
          <div class="brand-subtitle">Brand Identity · ${escapeHtml(activeTheme)} · ${escapeHtml(activeLocale.code.toUpperCase())}</div>
        </div>
      </div>
      <div class="row">
        <span class="brand-pill">${escapeHtml(uiCopy.brandPill)}</span>
        <button type="button" class="btn btn-primary btn-sm">${escapeHtml(uiCopy.brandCta)}</button>
      </div>
    </header>

    <section class="specimen-card">
      <div class="specimen-meta">Tier 1 · Surface &amp; Sample Copy (${escapeHtml(activeLocale.code.toUpperCase())} / ${activeLocale.dir.toUpperCase()})</div>
      <h1 class="h1">${escapeHtml(activeLocale.samples.heading)}</h1>
      <p class="body">${escapeHtml(activeLocale.samples.body)}</p>
      <div class="meta-line">${escapeHtml(activeLocale.samples.meta)}</div>
      ${
        activeLocale.dir === "rtl" && activeLocale.samples.bidiFragment
          ? `<div class="specimen-subtle">
               <div class="specimen-meta" style="margin-bottom:4px">BiDi Isolation Check</div>
               <div class="mono"><span class="bidi-isolate">${escapeHtml(activeLocale.samples.bidiFragment)}</span></div>
             </div>`
          : ""
      }
    </section>

    <section class="specimen-card">
      <div class="specimen-meta">Multi-Paragraph Reading Specimen (${escapeHtml(activeLocale.code.toUpperCase())})</div>
      <div class="prose-stack">
        <p>${escapeHtml(sampleParagraphs[0]!)}</p>
        <p class="secondary">${escapeHtml(sampleParagraphs[1]!)}</p>
        <p class="muted">${escapeHtml(sampleParagraphs[2]!)}</p>
      </div>
    </section>

    <section class="specimen-card">
      <div class="specimen-meta">Typography Scale &amp; Font Specimen</div>
      <div class="typo-row">
        <span class="meta-line" style="margin:0">Display / 28px · Bold</span>
        <div style="font-size:28px;font-weight:700;line-height:${headingLeading};letter-spacing:${headingTracking}">${isRtl ? "کشف هوشمند مکان‌های شهری با تایپوگرافی استاندارد" : "The quick brown fox jumps over the lazy dog"}</div>
      </div>
      <div class="typo-row">
        <span class="meta-line" style="margin:0">Heading / 18px · Semibold</span>
        <div style="font-size:18px;font-weight:600;line-height:${headingLeading};letter-spacing:${headingTracking}">${isRtl ? "توکن‌های طراحی، ریتم و کنتراست را در همه سطوح یکپارچه نگه می‌دارند." : "Design tokens keep surfaces, contrast, and rhythm consistent."}</div>
      </div>
      <div class="typo-row">
        <span class="meta-line" style="margin:0">Monospace / Tabular Numerals</span>
        <div class="mono" dir="ltr">48.1351° N, 11.5820° E · 0123456789 · --ds-brand-primary</div>
      </div>
    </section>

    <section class="specimen-card">
      <div class="specimen-meta">Interactive Controls &amp; Hover States</div>
      <div class="row" style="margin-bottom: 12px;">
        <button type="button" class="btn btn-primary">${escapeHtml(uiCopy.primary)}</button>
        <button type="button" class="btn btn-primary-hover-demo" title="Simulated :hover state">${escapeHtml(uiCopy.primaryHover)}</button>
        <button type="button" class="btn btn-secondary">${escapeHtml(uiCopy.secondary)}</button>
        <button type="button" class="btn btn-ghost">${escapeHtml(uiCopy.ghost)}</button>
      </div>
      <div class="row">
        <input class="input-demo" type="text" placeholder="${escapeHtml(uiCopy.inputPlaceholder)}" />
      </div>
    </section>

    <section class="specimen-card">
      <div class="specimen-meta">Semantic Status Grammar</div>
      <div class="row">
        <span class="badge" style="background:${v("successSoft", "#dcfce7")};color:${v("success", "#166534")}">${escapeHtml(uiCopy.success)}</span>
        <span class="badge" style="background:${v("warningSoft", "#fef9c3")};color:${v("warning", "#854d0e")}">${escapeHtml(uiCopy.warning)}</span>
        <span class="badge" style="background:${v("errorSoft", "#fee2e2")};color:${v("error", "#991b1b")}">${escapeHtml(uiCopy.error)}</span>
        <span class="badge" style="background:${v("infoSoft", "#dbeafe")};color:${v("info", "#1e40af")}">${escapeHtml(uiCopy.info)}</span>
      </div>
    </section>

    ${
      extraColorTokens.length > 0
        ? `<section class="specimen-card" dir="ltr">
            <div class="specimen-meta">Domain &amp; Additional Color Tokens (${extraColorTokens.length})</div>
            <div class="swatch-grid">
              ${extraColorTokens
                .map(
                  (t) => `<div class="swatch-tile">
                    <span class="swatch-chip" style="background:var(${escapeHtml(t.id)})"></span>
                    <div style="min-width:0">
                      <div style="font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.label)}</div>
                      <div class="mono" style="font-size:10px;opacity:0.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.id)}</div>
                    </div>
                  </div>`
                )
                .join("")}
            </div>
          </section>`
        : ""
    }

    ${
      spacingTokens.length > 0
        ? `<section class="specimen-card" dir="ltr">
            <div class="specimen-meta">Spacing &amp; Radii Rulers (Live Layout)</div>
            ${spacingTokens
              .map((t) => {
                const val = activeTokens[t.id] ?? "0px";
                const isRadius = t.category === "radius" || t.id.toLowerCase().includes("radius");
                return `<div class="ruler-row">
                  <span class="mono">${escapeHtml(t.id)}</span>
                  <div>${
                    isRadius
                      ? `<div class="radius-box" data-token-radius="${escapeHtml(t.id)}" style="border-radius:${escapeHtml(val)}"></div>`
                      : `<div class="ruler-bar" data-token-bar="${escapeHtml(t.id)}" style="width:${escapeHtml(val)}"></div>`
                  }</div>
                  <span class="mono" data-token-val="${escapeHtml(t.id)}">${escapeHtml(val)}</span>
                </div>`;
              })
              .join("")}
          </section>`
        : ""
    }

    ${customSpecimensHtml}
  </div>
  <script>
    window.addEventListener("message", function (event) {
      if (event.source !== window.parent) return;
      var msg = event.data;
      if (!msg || msg.type !== "token-studio:update") return;
      if (msg.tokens && typeof msg.tokens === "object") {
        var root = document.documentElement;
        var entries = Object.entries(msg.tokens);
        for (var i = 0; i < entries.length; i++) {
          var k = entries[i][0];
          var val = entries[i][1];
          if (typeof k === "string" && k.startsWith("--") && typeof val === "string") {
            root.style.setProperty(k, val);
          }
        }
        document.querySelectorAll("[data-token-val]").forEach(function (el) {
          var id = el.getAttribute("data-token-val");
          if (id && typeof msg.tokens[id] === "string") el.textContent = msg.tokens[id];
        });
        document.querySelectorAll("[data-token-bar]").forEach(function (el) {
          var id = el.getAttribute("data-token-bar");
          if (id && typeof msg.tokens[id] === "string") el.style.width = msg.tokens[id];
        });
        document.querySelectorAll("[data-token-radius]").forEach(function (el) {
          var id = el.getAttribute("data-token-radius");
          if (id && typeof msg.tokens[id] === "string") el.style.borderRadius = msg.tokens[id];
        });
      }
      if (Array.isArray(msg.fontUrls)) {
        msg.fontUrls.forEach(function (url) {
          if (typeof url !== "string" || !url.startsWith("https://")) return;
          if (!document.querySelector('link[href="' + CSS.escape(url) + '"]')) {
            var link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = url;
            document.head.appendChild(link);
          }
        });
      }
    });
  </script>
</body>
</html>`;
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  state,
  activeTheme,
  activeLocale,
  activeTokens,
  definitions,
  disablePointerEvents = false,
}) => {
  const [mode, setMode] = useState<"specimens" | "live">("specimens");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const latestTokensRef = useRef<TokenMap>(activeTokens);
  latestTokensRef.current = activeTokens;

  // Rebuild srcDoc ONLY when structural preview props change — never on token drags (eliminates flicker!)
  const structuralKey = useMemo(
    () =>
      JSON.stringify({
        name: state.name,
        theme: activeTheme,
        locale: activeLocale.code,
        roles: state.roles,
        specimens: state.preview.specimens.map((s) => s.id),
        defIds: definitions.map((d) => d.id),
      }),
    [state.name, activeTheme, activeLocale.code, state.roles, state.preview.specimens, definitions]
  );

  const srcDoc = useMemo(
    () =>
      buildIframeSrcDoc({
        state,
        activeTheme,
        activeLocale,
        activeTokens: latestTokensRef.current,
        definitions,
      }),
    [structuralKey]
  );

  const pushLiveTokens = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const rawTokens = latestTokensRef.current;
    const sanitizedTokens: TokenMap = {};
    for (const [k, val] of Object.entries(rawTokens)) {
      sanitizedTokens[k] = sanitizePreviewTokenValue(k, val, rawTokens);
    }
    const fontUrls = collectFontUrls(
      state.preview.fonts,
      activeLocale.fonts,
      rawTokens
    );
    win.postMessage(
      {
        type: "token-studio:update",
        tokens: sanitizedTokens,
        fontUrls,
      },
      "*"
    );
  };

  useEffect(() => {
    pushLiveTokens();
  }, [activeTokens, activeLocale.code, state.preview.fonts]);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60">
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("specimens")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
              mode === "specimens"
                ? "bg-zinc-800 text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Isolated Specimens
          </button>

          {state.preview.url && (
            <button
              type="button"
              onClick={() => setMode("live")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                mode === "live"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Live App
            </button>
          )}
        </div>

        {mode === "live" && state.preview.url && (
          <a
            href={state.preview.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:underline"
          >
            {state.preview.url}
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      <div className="relative flex-1 bg-zinc-950">
        {mode === "specimens" ? (
          <iframe
            ref={iframeRef}
            title="Isolated Token Preview"
            sandbox="allow-forms allow-scripts"
            srcDoc={srcDoc}
            onLoad={pushLiveTokens}
            className={`h-full w-full border-0 ${disablePointerEvents ? "pointer-events-none" : ""}`}
          />
        ) : (
          <iframe
            title="Live App Preview"
            src={state.preview.url}
            className={`h-full w-full border-0 bg-white ${disablePointerEvents ? "pointer-events-none" : ""}`}
          />
        )}
      </div>
    </div>
  );
};
