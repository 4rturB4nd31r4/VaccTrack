/** Normalize explicit Swiss booklet labels to stable vaccine target codes. */

// Semantic distinction used throughout this file:
// DIPHTHERIA (d) ≠ TETANUS (T) ≠ PERTUSSIS (pa) ≠ POLIO (IPV).
// POLIO is the OCR-layer name; the session wire format uses IPV.

export interface VaccineNormalization {
  vaccine_raw: string | null;
  mapped_antigens: string[];
  needs_review: boolean;
  warning: string | null;
}

const dt = ["DIPHTHERIA", "TETANUS"];
const dtp = [...dt, "PERTUSSIS"];
const dtpPolio = [...dtp, "POLIO"];
const hexa = [...dtpPolio, "HIB", "HEPATITIS_B"];

// The aliases come from the fictional DE/FR booklets, the BAG Swiss vaccination
// plan 2026, and the BAG RSV bulletin. The raw label retains formulation detail.
const aliasesByAntigens: [readonly string[], readonly string[]][] = [
  [dt, ["dT", "Td", "DiTe", "Td-pur", "Diphtérie-Tétanos", "Diphtherie-Tetanus"]],
  [[...dt, "POLIO"], ["Revaxis", "dT-IPV", "Td-IPV", "DiTe Polio"]],
  [dtp, ["Boostrix", "dTpa", "Tdap", "DiTePer"]],
  [
    dtpPolio,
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
  [hexa, ["Infanrix hexa", "DTPa-IPV-Hib-HBV", "DTPa-HBV-IPV/Hib"]],
  [["TETANUS"], ["Tetanus", "Tétanos", "Rappel tétanos"]],
  [["POLIO"], ["Polio", "Poliomyélite", "Poliomyelitis", "IPV", "OPV", "VPI", "VPO"]],
  [
    ["TBE"],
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
    ["COVID_19"],
    [
      "COVID-19",
      "COVID19",
      "COVID",
      "Comirnaty",
      "Comirnaty LP.8.1",
      "COVID Comirnaty",
      "COVID Comirnaty Booster",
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
  [["HERPES_ZOSTER"], ["Shingrix", "Zostavax", "Herpes Zoster", "Herpès zoster", "Gürtelrose", "Zona"]],
  [
    ["PNEUMOCOCCAL"],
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
    ["MENINGOCOCCAL_A", "MENINGOCOCCAL_C", "MENINGOCOCCAL_W", "MENINGOCOCCAL_Y"],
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
  [["MENINGOCOCCAL_B"], ["Bexsero", "Trumenba", "MenB", "Men B", "Meningokokken B", "Méningocoques B"]],
  [["MENINGOCOCCAL_C"], ["MenC", "Men C", "Menjugate", "NeisVac-C", "Meningitec", "Meningokokken C", "Méningocoques C"]],
  [["RSV"], ["RSV", "VRS", "Arexvy", "Abrysvo", "mResvia"]],
  [["HEPATITIS_A"], ["Hepatitis A", "Hépatite A", "Havrix", "HAV"]],
  [
    ["HEPATITIS_B"],
    ["Engerix-B", "Engerix-B 20", "Engerix-B 10", "Hepatitis B", "Hépatite B", "HBV"],
  ],
  [
    ["HEPATITIS_A", "HEPATITIS_B"],
    ["Twinrix", "Twinrix 720/20", "Hepatitis A+B", "Hépatite A+B"],
  ],
  [["MEASLES", "MUMPS", "RUBELLA"], ["MMR", "MMR II", "M-M-R II", "ROR", "Priorix"]],
  [["HPV"], ["HPV", "Gardasil", "Gardasil 9"]],
];

function removeCombiningDiacritic(mark: string): string {
  // As in Python, only remove marks with a nonzero canonical combining class.
  // A class-zero mark prevents these high- and low-class marks from reordering.
  const order = `\u0345${mark}\u0334`;
  return order.normalize("NFD") === order ? mark : "";
}

function labelKey(raw: string): string {
  return raw
    .replace(/[®™]/gu, "")
    .replace(/[‐‑‒–—]/gu, "-")
    .normalize("NFKD")
    .toLowerCase()
    // These Python case folds affect which inputs can match the ASCII keys.
    .replaceAll("ß", "ss")
    .replaceAll("\u0345", "\u03b9")
    .replace(/\p{M}/gu, removeCombiningDiacritic)
    .replace(/[\p{White_Space}\u001c-\u001f]+/gu, " ")
    .replace(/(?<=[\p{L}\p{N}_]) *- *(?=[\p{L}\p{N}_])/gu, " ")
    .replace(/ *\+ */gu, "+")
    .replace(/ +/g, " ")
    .replace(/^ +| +$/g, "");
}

const antigensByAlias = new Map(
  aliasesByAntigens.flatMap(([antigens, aliases]) =>
    aliases.map((alias) => [labelKey(alias), antigens] as const),
  ),
);

const UNCERTAIN_VACCINE = /[?…]|\.\.|\[(?:illegible|unclear|illisible|unleserlich)\]/i;

function containsAlias(label: string, alias: string): boolean {
  return label === alias || ` ${label} `.includes(` ${alias} `);
}

function antigensForLabel(raw: string): readonly string[] | undefined {
  const key = labelKey(raw);
  const exact = antigensByAlias.get(key);
  if (exact) return exact;

  // OCR often preserves both the brand and its composition, e.g.
  // “Boostrix® dTpa” or “Revaxis dT-IPV”. Combine complete aliases so that
  // plain dTpa never gains POLIO implicitly.
  const combined = new Set<string>();
  for (const [antigens, aliases] of aliasesByAntigens) {
    if (aliases.some((alias) => containsAlias(key, labelKey(alias)))) {
      antigens.forEach((antigen) => combined.add(antigen));
    }
  }
  return combined.size > 0 ? [...combined] : undefined;
}

/** Match a complete known label, keeping the original transcription intact. */
export function normalizeVaccine(vaccineRaw: string | null): VaccineNormalization {
  if (vaccineRaw === null || /^[\p{White_Space}\u001c-\u001f]*$/u.test(vaccineRaw)) {
    return {
      vaccine_raw: vaccineRaw,
      mapped_antigens: [],
      needs_review: true,
      warning: "Nome da vacina ausente ou ilegível.",
    };
  }

  if (UNCERTAIN_VACCINE.test(vaccineRaw)) {
    return {
      vaccine_raw: vaccineRaw,
      mapped_antigens: [],
      needs_review: true,
      warning: "Nome da vacina desconhecido ou ambíguo.",
    };
  }

  const antigens = antigensForLabel(vaccineRaw);
  if (antigens === undefined) {
    return {
      vaccine_raw: vaccineRaw,
      mapped_antigens: [],
      needs_review: true,
      warning: "Nome da vacina desconhecido ou ambíguo.",
    };
  }

  return {
    vaccine_raw: vaccineRaw,
    mapped_antigens: [...antigens],
    needs_review: false,
    warning: null,
  };
}
