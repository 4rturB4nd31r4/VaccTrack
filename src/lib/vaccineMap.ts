// Client-side helper mapping Swiss vaccine brand names and generic labels to
// canonical contract antigen codes. The short codes are intentionally distinct:
// d = diphtheria, T = tetanus, pa = pertussis, IPV = inactivated poliovirus.
// The OCR layer calls the last one POLIO; booklet-session.ts converts POLIO to
// IPV at the client/server contract boundary. These codes must never be merged.

const ALIAS_GROUPS: [readonly string[], readonly string[]][] = [
  [["d", "T"], ["dT", "Td", "DiTe", "Td-pur", "Diphtérie-Tétanos", "Diphtherie-Tetanus"]],
  [["d", "T", "IPV"], ["Revaxis", "dT-IPV", "Td-IPV", "DiTe Polio"]],
  [["d", "T", "pa"], ["Boostrix", "dTpa", "Tdap", "DiTePer"]],
  [
    ["d", "T", "pa", "IPV"],
    [
      "Boostrix Polio",
      "Boostrix IPV",
      "Repevax",
      "Infanrix DTPa-IPV",
      "dTpa-IPV",
      "Tdap-IPV",
      "DTP-Polio",
      "DTPa-Polio",
      "DTPa-IPV",
      "DiTePer + Polio",
      "DiTePer Polio",
      "DiTe Per Polio",
    ],
  ],
  [["d", "T", "pa", "IPV", "Hib", "HBV"], ["Infanrix hexa", "DTPa-IPV-Hib-HBV", "DTPa-HBV-IPV/Hib"]],
  [["T"], ["Tetanus", "Tétanos", "Rappel tétanos", "rappel Tétanos"]],
  [["IPV"], ["Polio", "Poliomyélite", "Poliomyelitis", "IPV", "OPV", "VPI", "VPO"]],
  [
    ["FSME"],
    [
      "FSME",
      "TBE",
      "FSME-Immun",
      "FSME-Immun 0,5 ml",
      "FSME-Immun 0.5 ml",
      "FSME Immun",
      "Encepur",
      "Encepur N",
      "Encéphalite à tiques",
      "Frühsommer-Meningoenzephalitis",
    ],
  ],
  [
    ["COVID19"],
    [
      "COVID-19",
      "COVID19",
      "COVID",
      "Comirnaty",
      "Comirnaty LP.8.1",
      "Covid Comirnaty",
      "Covid Comirnaty Booster",
      "Spikevax",
      "Spikevax LP.8.1",
    ],
  ],
  [
    ["INFLUENZA"],
    [
      "Influenza",
      "Grippe",
      "Grippe saisonnière",
      "Efluelda",
      "Influvac",
      "Influvac Tetra",
      "Fluarix",
      "Fluarix Tetra",
      "Vaxigrip",
      "Vaxigrip Tetra",
    ],
  ],
  [["HZ"], ["Shingrix", "Zostavax", "Herpes Zoster", "Herpès zoster", "Gürtelrose", "Zona"]],
  [
    ["PNEUMO"],
    [
      "Pneumovax",
      "Pneumovax 23",
      "PPV23",
      "PPSV23",
      "Prevenar",
      "Prevenar 13",
      "Prevnar 13",
      "Prevenar 20",
      "Apexxnar",
      "Vaxneuvance",
      "Capvaxive",
      "Pneumokokken",
      "Pneumocoques",
      "Pneumococcal",
      "PCV13",
      "PCV15",
      "PCV20",
      "PCV21",
    ],
  ],
  [
    ["MEN_ACWY"],
    [
      "Menveo",
      "MenQuadfi",
      "Nimenrix",
      "Mencevax",
      "Mencevax ACWY",
      "Mencevax ACWY (Reise)",
      "MenACWY",
      "Men ACWY",
      "Meningokokken ACWY",
      "Méningocoques ACWY",
    ],
  ],
  [["MEN_B"], ["Bexsero", "Trumenba", "MenB", "Men B", "Meningokokken B", "Méningocoques B"]],
  [["MEN_C"], ["MenC", "Men C", "Menjugate", "NeisVac-C", "Meningitec", "Meningokokken C", "Méningocoques C"]],
  [["RSV"], ["RSV", "VRS", "Arexvy", "Abrysvo", "mRESVIA", "mResvia"]],
  [["HAV"], ["Hepatitis A", "Hépatite A", "Havrix", "HAV"]],
  [["HBV"], ["Engerix-B", "Engerix-B 20", "Engerix-B 10", "Hepatitis B", "Hépatite B", "HBV"]],
  [["HAV", "HBV"], ["Twinrix", "Twinrix 720/20", "Hepatitis A+B", "Hépatite A+B"]],
  [["MMR"], ["MMR", "MMR II", "MMR-II", "M-M-R II", "ROR", "Priorix"]],
  [["HPV"], ["HPV", "Gardasil", "Gardasil 9"]],
];

function normalizeKey(raw: string): string {
  return raw
    .replace(/[®™]/gu, "")
    .replace(/[‐‑‒–—]/gu, "-")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replace(/[-_]+/g, " ")
    .replace(/\s*\+\s*/g, " + ")
    .replace(/\s+/g, " ")
    .trim();
}

const ALIAS_MAP = new Map<string, readonly string[]>(
  ALIAS_GROUPS.flatMap(([antigens, aliases]) =>
    aliases.map((alias) => [normalizeKey(alias), antigens] as const),
  ),
);

import type { VaccinationEntry, VaccineKey } from "@/types/contract";

const VACCINE_ANTIGENS: Record<VaccineKey, readonly string[]> = {
  influenza: ["INFLUENZA"],
  covid19: ["COVID19", "COVID_19"],
  fsme: ["FSME"],
  herpes_zoster: ["HZ", "HERPES_ZOSTER"],
  dt_dtpa: ["d", "D", "T", "pa", "Pa"],
  pneumococcal: ["PNEUMO", "PNEUMOCOCCAL"],
  meningococcal: ["MEN_ACWY", "MEN_B", "MEN_C", "MENINGOCOCCAL_A", "MENINGOCOCCAL_B", "MENINGOCOCCAL_C"],
  rsv: ["RSV"],
};

export function matchesVaccineEntry(row: Pick<VaccinationEntry, "mapped_antigens">, key: VaccineKey): boolean {
  const targets = VACCINE_ANTIGENS[key];
  return row.mapped_antigens.some((antigen) => targets.includes(antigen));
}

export const SELECTABLE_ANTIGENS = [
  "d",
  "T",
  "pa",
  "IPV",
  "FSME",
  "INFLUENZA",
  "COVID19",
  "HZ",
  "PNEUMO",
  "MEN_ACWY",
  "MEN_B",
  "MEN_C",
  "RSV",
  "MMR",
  "Hib",
  "HAV",
  "HBV",
  "HPV",
] as const;

const UNCERTAIN_LABEL = /[?…]|\.\.|\[(?:illegible|unclear|illisible|unleserlich)\]/i;

export function inferAntigensFromLabel(raw: string): string[] | null {
  if (UNCERTAIN_LABEL.test(raw)) return null;
  const key = normalizeKey(raw);
  if (!key) return null;
  const hit = ALIAS_MAP.get(key);
  if (hit) return [...hit];

  // OCR may return a brand together with its composition, e.g.
  // “Boostrix® dTpa” or “Revaxis dT-IPV”. Match complete normalized aliases;
  // this deliberately does not add IPV to plain dTpa.
  const combined = new Set<string>();
  for (const [antigens, aliases] of ALIAS_GROUPS) {
    if (aliases.some((alias) => {
      const aliasKey = normalizeKey(alias);
      return key === aliasKey || ` ${key} `.includes(` ${aliasKey} `);
    })) {
      antigens.forEach((antigen) => combined.add(antigen));
    }
  }
  return combined.size > 0 ? [...combined] : null;
}

/** The expected complete antigen set for a recognized label, or null if unknown. */
export function expectedAntigensForLabel(raw: string): readonly string[] | null {
  return inferAntigensFromLabel(raw);
}

/** Unknown labels remain editable, but cannot be confirmed until recognized. */
export function possibleAntigensForLabel(raw: string): readonly string[] {
  return expectedAntigensForLabel(raw) ?? SELECTABLE_ANTIGENS;
}
