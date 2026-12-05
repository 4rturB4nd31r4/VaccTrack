// Client-side helper mapping Swiss vaccine brand names and generic labels to canonical contract antigen codes.
// Brand names are used exclusively to interpret booklet inputs; outputs remain strictly brand-neutral.

const CORE_ANTIGENS = new Set([
  "d",
  "T",
  "pa",
  "IPV",
  "FSME",
  "COVID19",
  "INFLUENZA",
  "HZ",
  "PNEUMO",
  "MEN_ACWY",
  "MEN_B",
  "RSV",
]);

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
  [["IPV"], ["Polio", "Poliomyélite", "Poliomyelitis", "IPV", "VPI"]],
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
  [["HZ"], ["Shingrix", "Herpes Zoster", "Herpès zoster", "Gürtelrose", "Zona"]],
  [
    ["PNEUMO"],
    [
      "Pneumovax",
      "Pneumovax 23",
      "PPV23",
      "PPSV23",
      "Prevenar",
      "Prevenar 13",
      "Prevenar 20",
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

export function inferAntigensFromLabel(raw: string): {
  mapped_antigens: string[];
  in_core_scope: boolean;
} | null {
  const key = normalizeKey(raw);
  if (!key) return null;
  const hit = ALIAS_MAP.get(key);
  if (!hit) return null;
  return {
    mapped_antigens: [...hit],
    in_core_scope: hit.some((a) => CORE_ANTIGENS.has(a)),
  };
}
