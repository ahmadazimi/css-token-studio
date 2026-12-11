import type { TextDirection } from "./types";

export interface LocaleSamples {
  heading: string;
  body: string;
  meta: string;
  bidiFragment?: string;
}

export interface LocaleEntry {
  code: string;
  label?: string;
  dir?: TextDirection;
  selector?: string | string[];
  fonts?: string[];
  samples?: Partial<LocaleSamples>;
}

export interface ResolvedLocale {
  code: string;
  label: string;
  dir: TextDirection;
  selectors: string[];
  fonts: string[];
  samples: LocaleSamples;
}

const RTL_LANG_CODES = new Set([
  "ar",
  "fa",
  "he",
  "iw",
  "ur",
  "ps",
  "ckb",
  "dv",
  "sd",
  "yi",
  "ug",
  "ks",
  "ku",
  "nqo",
  "syr",
]);

const BUILTIN_SAMPLES: Record<string, LocaleSamples> = {
  en: {
    heading: "Curated Neighborhood Discovery",
    body: "Grounded place recommendations with verified opening hours, calm hierarchy, and zero ad-clutter.",
    meta: "Downtown · Verified 12m ago · 4.8 (142 reviews)",
  },
  fa: {
    heading: "کشف مکان‌های منتخب شهری",
    body: "پیشنهادهای مستند با ساعات کاری دقیق، خوانایی بالا در خط فارسی و بدون شلوغی تبلیغاتی.",
    meta: "مرکز شهر · تاییدشده ۱۲ دقیقه پیش · ۴.۸",
    bidiFragment: "تلفن: +98 21 8800 1200 · https://example.com/fa/places/sample · 35.6892° N",
  },
  ar: {
    heading: "اكتشاف الأماكن الحضرية المختارة",
    body: "توصيات موثقة مع ساعات العمل الدقيقة وتباين واضح للنصوص العربية.",
    meta: "تم التحقق قبل ١٢ دقيقة · ٤.٨",
    bidiFragment: "الهاتف: +971 4 123 4567 · https://example.com/ar · 25.2048° N",
  },
  de: {
    heading: "Kuratierte Stadtentdeckung",
    body: "Verifizierte Orts-Empfehlungen mit klaren Öffnungszeiten und ruhiger Typografie.",
    meta: "München · Vor 12 Min. geprüft · 4,8",
  },
  fr: {
    heading: "Découverte Urbaine Sélectionnée",
    body: "Recommandations vérifiées avec horaires exacts et hiérarchie visuelle apaisée.",
    meta: "Vérifié il y a 12 min · 4,8",
  },
  es: {
    heading: "Descubrimiento Urbano Curado",
    body: "Recomendaciones verificadas con horarios precisos y jerarquía tipográfica clara.",
    meta: "Verificado hace 12 min · 4,8",
  },
  ja: {
    heading: "厳選された都市スポット発見",
    body: "検証済みの営業時間と明確なタイポグラフィによる落ち着いたおすすめ情報。",
    meta: "12分前に確認済み · 4.8",
  },
};

export function detectTextDirection(code: string): TextDirection {
  const normalized = code.trim();
  if (!normalized) return "ltr";

  try {
    const locale = new Intl.Locale(normalized) as Intl.Locale & {
      getTextInfo?: () => { direction?: string };
      textInfo?: { direction?: string };
    };
    const dir = locale.getTextInfo?.()?.direction ?? locale.textInfo?.direction;
    if (dir === "rtl" || dir === "ltr") {
      return dir;
    }
    const baseLang = locale.language.toLowerCase();
    if (RTL_LANG_CODES.has(baseLang)) {
      return "rtl";
    }
  } catch {
    const base = normalized.split(/[-_]/)[0]?.toLowerCase() ?? "";
    if (RTL_LANG_CODES.has(base)) {
      return "rtl";
    }
  }

  return "ltr";
}

export function formatLocaleLabel(code: string): string {
  try {
    const display = new Intl.DisplayNames(["en"], { type: "language" });
    const base = code.split(/[-_]/)[0] ?? code;
    const name = display.of(code) ?? display.of(base);
    if (name) {
      return `${name} (${code})`;
    }
  } catch {
    // Fallback below
  }
  return code.toUpperCase();
}

export function getDefaultSamplesForLocale(code: string): LocaleSamples {
  const base = code.split(/[-_]/)[0]?.toLowerCase() ?? "en";
  return BUILTIN_SAMPLES[code.toLowerCase()] ?? BUILTIN_SAMPLES[base] ?? BUILTIN_SAMPLES.en!;
}

export function resolveLocaleEntries(
  locales?: Array<string | LocaleEntry>
): ResolvedLocale[] {
  const rawList: Array<string | LocaleEntry> =
    locales && locales.length > 0 ? locales : ["en"];

  return rawList.map((entry) => {
    if (typeof entry === "string") {
      const dir = detectTextDirection(entry);
      return {
        code: entry,
        label: formatLocaleLabel(entry),
        dir,
        selectors: [`:lang(${entry})`, `[lang="${entry}"]`],
        fonts: [],
        samples: getDefaultSamplesForLocale(entry),
      };
    }

    const dir = entry.dir ?? detectTextDirection(entry.code);
    const defaults = getDefaultSamplesForLocale(entry.code);
    const selectors = entry.selector
      ? Array.isArray(entry.selector)
        ? entry.selector
        : [entry.selector]
      : [`:lang(${entry.code})`, `[lang="${entry.code}"]`];

    return {
      code: entry.code,
      label: entry.label ?? formatLocaleLabel(entry.code),
      dir,
      selectors,
      fonts: entry.fonts ?? [],
      samples: {
        heading: entry.samples?.heading ?? defaults.heading,
        body: entry.samples?.body ?? defaults.body,
        meta: entry.samples?.meta ?? defaults.meta,
        bidiFragment: entry.samples?.bidiFragment ?? defaults.bidiFragment,
      },
    };
  });
}

export function hasRtlLocale(locales: ResolvedLocale[]): boolean {
  return locales.some((locale) => locale.dir === "rtl");
}
