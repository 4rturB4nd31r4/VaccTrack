import type { Lang } from "@/types/contract";

export interface SourceReference {
  label: string;
  url: string | null;
}

const PAGE_PREFIX: Record<Lang, string> = {
  de: "S.",
  fr: "p.",
  en: "p.",
  it: "p.",
};

const KNOWN_LABELS: { match: RegExp; labels: Record<Lang, string> }[] = [
  {
    match: /schweizerischer.*impfplan|impfplan_2026/i,
    labels: {
      de: "BAG Impfplan 2026",
      fr: "Plan de vaccination OFSP 2026",
      en: "FOPH Vaccination Plan 2026",
      it: "Piano vaccinale UFSP 2026",
    },
  },
  {
    match: /klv_art.*12a|prophylaktische-impfungen/i,
    labels: {
      de: "BAG KLV Art. 12a (2027)",
      fr: "OFSP OPAS art. 12a (2027)",
      en: "FOPH KLV Art. 12a (2027)",
      it: "UFSP OPre art. 12a (2027)",
    },
  },
  {
    match: /kommentar.*klv/i,
    labels: {
      de: "BAG KLV-Kommentar 2026",
      fr: "Commentaire OPAS OFSP 2026",
      en: "FOPH KLV Commentary 2026",
      it: "Commento OPre UFSP 2026",
    },
  },
  {
    match: /pharmasuisse\.org/i,
    labels: {
      de: "pharmaSuisse Kantonsliste",
      fr: "Liste cantonale pharmaSuisse",
      en: "pharmaSuisse Cantonal List",
      it: "Lista cantonale pharmaSuisse",
    },
  },
  {
    match: /bag-bulletin-2026-1-36/i,
    labels: {
      de: "BAG-Bulletin RSV 2026",
      fr: "Bulletin OFSP VRS 2026",
      en: "FOPH Bulletin RSV 2026",
      it: "Bollettino UFSP VRS 2026",
    },
  },
  {
    match: /swissmedicinfo\.ch/i,
    labels: {
      de: "Swissmedicinfo",
      fr: "Swissmedicinfo",
      en: "Swissmedicinfo",
      it: "Swissmedicinfo",
    },
  },
  {
    match: /infovac\.ch/i,
    labels: {
      de: "InfoVac",
      fr: "InfoVac",
      en: "InfoVac",
      it: "InfoVac",
    },
  },
];

const CANTONAL_PREFIX: Record<Lang, string> = {
  de: "Kantonale Quelle",
  fr: "Source cantonale",
  en: "Cantonal source",
  it: "Fonte cantonale",
};

const URL_PATTERN = /https?:\/\/[^\s<>]+/gi;

function stripTrailingPunctuation(rawUrl: string): [string, string] {
  let clean = rawUrl;
  let trailing = "";
  while (/[.,;:!?]$/.test(clean)) {
    trailing = clean.slice(-1) + trailing;
    clean = clean.slice(0, -1);
  }
  // Keep balanced parentheses inside URLs like "(3).pdf", trim stray closing paren.
  while (clean.endsWith(")") && (clean.match(/\(/g)?.length ?? 0) < (clean.match(/\)/g)?.length ?? 0)) {
    trailing = ")" + trailing;
    clean = clean.slice(0, -1);
  }
  return [clean, trailing];
}

function labelForUrl(url: string, lang: Lang): string {
  const pageMatch = /#page=(\d+)/i.exec(url);
  const pageSuffix = pageMatch ? ` · ${PAGE_PREFIX[lang]} ${pageMatch[1]}` : "";
  for (const entry of KNOWN_LABELS) {
    if (entry.match.test(url)) {
      return `${entry.labels[lang]}${pageSuffix}`;
    }
  }
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "");
    return `${CANTONAL_PREFIX[lang]} (${host})${pageSuffix}`;
  } catch {
    return `${CANTONAL_PREFIX[lang]}${pageSuffix}`;
  }
}

/** Convert an official URL or check hint into a concise human-readable label plus safe clickable URL. */
export function formatSourceReference(raw: string, lang: Lang): SourceReference {
  const trimmed = raw.trim();
  const match = URL_PATTERN.exec(trimmed);
  URL_PATTERN.lastIndex = 0;
  if (!match) return { label: trimmed, url: null };
  const [url] = stripTrailingPunctuation(match[0]);
  return { label: labelForUrl(url, lang), url };
}

/** Replace any raw URLs embedded in prose with concise localized reference labels. */
export function compactSourceText(text: string, lang: Lang): string {
  return text.replace(URL_PATTERN, (matched) => {
    const [url, trailing] = stripTrailingPunctuation(matched);
    return `${labelForUrl(url, lang)}${trailing}`;
  });
}
