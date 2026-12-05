import cantonalSources from "@/data/cantonal_sources_2027.json";
import { CANTONS } from "@/lib/cantons";
import type { Citation, VaccineKey } from "@/types/contract";

// Document titles, versions and original links come from 04_Sources_metadata.xlsx.
const DOCUMENTS = {
  D01: {
    document: "Schweizerischer Impfplan 2026",
    version: "Stand Februar 2026",
    date: "2026-02",
    url: "https://www.bag.admin.ch/dam/de/sd-web/Oj0BSN-w-Ggs/Schweizerischer%20Impfplan_2026_DE_Web_final%20(3).pdf",
  },
  D02: {
    document: "Referenzdokument Prophylaktische Impfungen (KLV Art. 12a)",
    version: "Version of 01.01.2027 (replaces version of 01.07.2026)",
    date: "2027-01-01",
    url: "https://www.bag.admin.ch/dam/de/sd-web/i47oc0NkmKhD/KLV_Art.%2012a_Referenzdokument%20Prophylaktische%20Impfungen%20vom%201.%20Januar%202027.pdf",
  },
  D03: {
    document: "Kommentar zu den Änderungen der KLV vom 9. Juni 2026 per 1. Juli 2026 und 1. Januar 2027 (AS 2026 336)",
    version: "Amendment of 09.06.2026, published 24.06.2026",
    date: "2026-06-24",
    url: "https://www.bag.admin.ch/dam/it/sd-web/hB7uwEMylr2J/Kommentar%20zu%20den%20%C3%84nderungen%20der%20KLV%20per%201.7.2026%20und%201.1.2027.pdf",
  },
  D04: {
    document: "Erlaubte Impfungen in der Apotheke nach Kantonen",
    version: "Stand 11.11.2026",
    date: "2026-11-11",
    url: "https://pharmasuisse.org/system/files/media/documents/2026-11/261111_Erlaubte%20Impfungen%20in%20der%20Apotheke%20nach%20Kantonen.pdf",
  },
  D05: {
    document: "Empfehlungen zur Impfung und Immunisierung gegen das Respiratorische Synzytial-Virus (RSV), Update 2026 (BAG Bulletin 2026, 1, 36–88)",
    version: "Published 29.09.2026",
    date: "2026-09-29",
    url: "https://www.bag.admin.ch/de/bag-bulletin-2026-1-36",
  },
} as const;

const CANTONAL_WORKBOOK = {
  source_id: "T01",
  document: "Cantonal table: vaccinations allowed in pharmacies (8 vaccines × 26 cantons)",
  version: "Freeze date 02.12.2026",
  date: "2026-12-02",
} as const;

export const DATA_FREEZE_DATE = CANTONAL_WORKBOOK.date;
export const APPROVED_LINKS = {
  patientInformation: "https://www.infovac.ch",
  productInformation: "https://www.swissmedicinfo.ch",
  vaccinationPlan: "https://www.bag.admin.ch/de/schweizerischer-impfplan",
  reimbursement: "https://www.bag.admin.ch/de/prophylaktische-impfungen",
} as const;

function excerpt(
  source_id: keyof typeof DOCUMENTS,
  page: number,
  section: string,
  passage: string,
): Citation {
  const document = DOCUMENTS[source_id];
  return {
    ...document,
    source_id,
    locator: `${section} · PDF p. ${page}`,
    passage,
    url: source_id === "D05" ? document.url : `${document.url}#page=${page}`,
  };
}

// Preserve the original language. Normalize line wrapping and separate noncontiguous
// passages with an explicit omission marker.
const VACCINE_CITATIONS: Record<VaccineKey, Citation[]> = {
  influenza: [
    excerpt(
      "D01",
      15,
      "§ 1.5 c)",
      "Die jährliche Impfung gegen saisonale Influenza wird Personen im Alter von ≥ 65 Jahre als ergänzende Impfung primär für den individuellen Schutz empfohlen. Personen im Alter ≥ 65 Jahre haben ein erhöhtes Risiko für einen schweren Verlauf. Die Impfung soll vorzugsweise zwischen Mitte Oktober und dem Beginn der Grippewelle erfolgen.",
    ),
    excerpt(
      "D01",
      24,
      "§ 3.1 e)",
      "Die saisonale Grippeimpfung wird empfohlen für Personen mit erhöhtem Komplikationsrisiko und / oder erhöhtem Übertragungsrisiko im Vergleich zu Allgemeinbevölkerung [36, 37]:",
    ),
    excerpt(
      "D02",
      6,
      "§ 4.6",
      "Personen ab 65 Jahren\n1 Dosis jährlich zur Abdeckung der Grippesaison",
    ),
    excerpt(
      "D02",
      7,
      "§ 4.6",
      "Schwangere Personen und Personen, die in den letzten 4 Wochen entbunden haben\n1 Dosis zur Abdeckung der jährlichen Grippesaison",
    ),
  ],
  covid19: [
    excerpt(
      "D01",
      30,
      "§ 3.1 k)",
      "Alle Risikopersonen im Alter ≥ 16 Jahre (Ausnahme nach Stammzelltransplantation, siehe unten)\n• 1 Dosis (unabhängig von vorgängiger Anzahl Impfdosen / Erkrankungen)\n• Minimalabstand von 6 Monaten zur letzten Impfung oder bestätigten Covid-19-Infektion\n• Impfung jährlich wiederholen, idealerweise zwischen Mitte Oktober und Dezember",
    ),
    excerpt(
      "D02",
      17,
      "§ 4.16",
      "Personen ab 65 Jahren\n1 Dosis im Herbst/Winter\n[…]\nSchwangere Frauen\n1 Dosis in jeder Schwangerschaft ab dem 2. Trimenon",
    ),
  ],
  fsme: [
    excerpt(
      "D01",
      22,
      "§ 3.1 a)",
      "3 Dosen zu den Zeitpunkten 0, 1 und 6 – 12 Monate (Intervall zwischen 2. und 3. Dosis gemäss Zulassung für den verwendeten Impfstoff).\n[…]\nEine Auffrischimpfung wird alle 10 Jahre empfohlen.",
    ),
    excerpt(
      "D02",
      14,
      "§ 4.11",
      "Personen ab 3 Jahren (ab 1 Jahr bei erhöhtem Risiko einer Zeckenexposition im Einzelfall), die in einem FSME-Risikogebiet wohnen oder sich dort zeitweise aufhalten.\nAls FSME-Risikogebiet gilt die ganze Schweiz mit Ausnahme des Kantons Tessin. Die Impfung ist aber auch indiziert bei Personen aus dem Kanton Tessin, die sich zeitweise in einem Risikogebiet aufhalten.\n3 Dosen zur Grundimmunisierung, bei immundefizienten Personen ggf. eine 4. Dosis\ndanach Auffrischimpfung alle 10 Jahre",
    ),
  ],
  herpes_zoster: [
    excerpt(
      "D01",
      24,
      "§ 3.1 d)",
      "Personen ≥ 18 Jahre, die derzeit an einer schweren Immunschwäche leiden oder die aktuell bzw. in absehbarer Zeit eine immunsuppressive Behandlung erhalten:\n• 2 Dosen zu den Zeitpunkten 0 und (1–)2 Monate (2. Dosis idealerweise innerhalb 6 Monate).",
    ),
    excerpt(
      "D02",
      19,
      "§ 4.17",
      "Kostenübernahme nur bei Verwendung des adjuvantierten Subunit-Impfstoffs\n[…]\nPersonen ab 65 Jahren\n2 Dosen im Abstand von 2 Monaten\n[…]\nPersonen ab 50 Jahren mit einer aktuellen oder zukünftigen (insbesondere zellulären) Immunschwäche.",
    ),
  ],
  dt_dtpa: [
    excerpt(
      "D01",
      7,
      "Tab. 1, Fn. 13",
      "Zwischen 25 – 64 Jahren werden dT-Auffrischimpfungen im Intervall von 20 Jahren empfohlen, ab 65 Jahren im Intervall von 10 Jahren. Dabei bestimmt das Alter bei Verabreichung einer Auffrischimpfung das Intervall zur nächsten Auffrischimpfung. Für Personen mit einer Immundefizienz sind dT-Auffrischimpfungen weiterhin alle 10 Jahre empfohlen.",
    ),
    excerpt(
      "D01",
      7,
      "Tab. 1, Fn. 14",
      "Pertussis-Auffrisch- oder Nachholimpfung mit 1 Dosis (-pa): für alle Personen im Alter von 25 Jahren sowie unabhängig vom Alter bei regelmässigem Kontakt mit Säuglingen < 6 Monate (z. B. werdende Väter, Betreuungspersonen), falls letzte Dosis ≥ 10 Jahre zurückliegt und für schwangere Frauen in jeder Schwangerschaft (unabhängig vom Impfstatus, siehe Kapitel 3.1).",
    ),
    excerpt(
      "D02",
      4,
      "§ 4.1",
      "Alter 16–24 Jahre: Auffrischimpfung\n1 Dosis alle 10 Jahre (nach letzter Dosis)\nAlter 25 Jahre: Auffrischimpfung\n1 Dosis\nAlter 25–64 Jahre: Auffrischimpfung\n1 Dosis alle 20 Jahre (nach letzter Dosis) (bei Immundefizienz s. unten)\nPersonen ab 65 Jahren: Auffrischimpfung\n1 Dosis alle 10 Jahre (nach letzter Dosis)",
    ),
    excerpt(
      "D02",
      5,
      "§ 4.2",
      "Keine Kostenübernahme zum indirekten Schutz von anderen Personen (Familie, Beruf)",
    ),
  ],
  pneumococcal: [
    excerpt(
      "D01",
      7,
      "Tab. 1, Fn. 16",
      "Für Personen ≥ 65 Jahre, welche PCV-ungeimpft sind oder nur mit PCV13 (vor ≥ 1 Jahr) geimpft wurden: eine einmalige Impfdosis mit PCV20 oder PCV21. Falls bereits PCV15-geimpft (vor ≥ 1 Jahr): einmalige Dosis mit PCV21.",
    ),
    excerpt(
      "D01",
      27,
      "§ 3.1 h)",
      "Wurde eine Risikoperson ausschliesslich mit PPV23 geimpft (in der Schweiz seit 2014 nicht mehr empfohlen), so ist ein Minimalabstand von 12 Monaten vor der PCV-Impfung einzuhalten, um eine optimale Immunantwort auf PCV zu erhalten.",
    ),
    excerpt(
      "D02",
      10,
      "§ 4.8",
      "Kostenübernahme der Impfung bei Personen mit einem erhöhten Risiko nur bei Kindern bis 5 Jahre sowie bei Personen ab 18 Jahren.\n• Kostenübernahme nur bei Verwenden eines Pneumokokken-Konjugatimpfstoffs (PCV).",
    ),
    excerpt(
      "D02",
      10,
      "§ 4.8 · ≥ 65",
      "Zusatzimpfung für Personen ab 65 Jahren, die sich seit dem 01.01.2023 bis 31.12.2025 mit einem 13- oder 15-valenten PCV-Impfstoff impfen liessen.",
    ),
  ],
  meningococcal: [
    excerpt(
      "D01",
      25,
      "§ 3.1 f)",
      "Meningokokkenimpfungen gegen die Serogruppen A, C, W, Y und gegen die Serogruppe B werden ab dem Alter von 2 Monaten für Personen mit medizinischen Risikofaktoren einer invasiven Erkrankung (IME) oder mit einem erhöhten Expositionsrisiko empfohlen [39].",
    ),
    excerpt(
      "D01",
      14,
      "§ 1.3 b)",
      "Impfschema für die ergänzende Impfung gegen Meningokokken der Serogruppen A,C,W,Y mit MCV-ACWY (Jugendliche im Alter 11–15 Jahre)\n• 1 Impfdosis\n[…]\nImpfschema für die ergänzende Impfung gegen Meningokokken der Serogruppen B mit 4CMenB (Jugendliche im Alter 11–15 Jahre)\n• 2 Dosen 4CMenB (Minimalintervall 1 Monat).",
    ),
    excerpt("D02", 12, "§ 4.9", "Jugendliche 11-19 Jahre\n1 Dosis"),
    excerpt("D02", 13, "§ 4.10", "Jugendliche 11–19 Jahre\n2 Dosen"),
  ],
  rsv: [
    excerpt(
      "D05",
      6,
      "RSV · Erwachsene",
      "Eine einzelne Dosis mit einem zugelassenen Impfstoff gegen RSV, präferentiell vor oder zu Beginn einer RSV-Welle. Gemäss aktuellem Wissenstand ist eine Dosis mindestens 3 Jahre wirksam. Ob und wann eine allfällige Auffrischimpfung erforderlich sein wird, wird anhand der in den nächsten Jahren hinzukommenden Daten evaluiert.",
    ),
    excerpt(
      "D05",
      6,
      "RSV · Altersgruppen",
      "1. Als ergänzende Impfung für alle Personen ab 75 Jahren.\n2. Als Risikogruppenimpfung für Personen zwischen 65 und 74 Jahren mit einem hohen Risiko für eine schwere RSV-Erkrankung. Dazu gehören: siehe Tabelle 3 (rechte Spalte).\n3. Als Risikogruppenimpfung für Patientinnen und Patienten im Alter von 18 bis 64 Jahren mit einem sehr hohen Risiko für eine schwere RSV-Erkrankung. Dazu gehören: siehe Tabelle 3 (linke Spalte).",
    ),
    excerpt(
      "D05",
      11,
      "Vergütung",
      "Hinweis: Per 2026 und bis auf weiteres nicht vergütet sind die RSV-Impfungen für nicht-schwangere Personen. Die Frage nach einer möglichen Vergütung bei anderen Indikationen und Zielgruppen ist in Abklärung.",
    ),
    excerpt(
      "D05",
      4,
      "RSV · Schwangerschaft",
      "Abrysvo® soll allen Schwangeren zwischen der 32+0 und 36+0 SSW (Schwangerschaftswoche) angeboten und verabreicht werden, wenn der voraussichtliche Geburtstermin zwischen Anfang Oktober und Ende März liegt, und sofern nicht vorgesehen ist, dass das Neugeborene mAB erhalten wird (vergl. Algorithmus in Abb. 1).\n[…]\nDie RSV-Impfung für Schwangere wird aktuell einmalig und nicht bei darauf folgenden Schwangerschaften empfohlen.",
    ),
    excerpt(
      "D03",
      4,
      "§ 2.3",
      "Aufgrund einer Änderung im Wortlaut der Swissmedic-Zulassung auf «im Gestationsalter von 32 0/7 bis und mit 36 0/7 Schwangerschaftswochen» wird die bisherige Formulierung im «Referenzdokument Prophylaktische Impfungen» ab der Version vom 1. Juli 2026 präzisiert.",
    ),
  ],
};

const FEDERAL_CITATIONS = [
  excerpt(
    "D03",
    3,
    "§ 2.1",
    "Basierend auf Artikel 24 Absatz 3 des Heilmittelgesetztes (HMG; SR 812.21) erteilen die Kantone den Apothekerinnen und Apothekern die Bewilligung zum Impfen und bezeichnen, welche Impfungen dies im jeweiligen Kanton betrifft.\nFür die Kostenübernahme gilt das Mindestalter der Versicherten von 16 Jahren.",
  ),
  excerpt(
    "D02",
    2,
    "§ 2",
    "Seit dem 1. Januar 2026 sind die Impfungen nach Artikel 12a KLV und die dazugehörige Beratung von der Franchise befreit. Der Selbstbehalt für die Versicherten bleibt unverändert.\nBei beruflichen und reisemedizinischen Indikationen erfolgt keine Kostenübernahme durch die OKP.",
  ),
  excerpt(
    "D02",
    2,
    "§ 2 · SL",
    "In der SL festgelegte Limitierungen eines Impfstoffs sind zusätzlich zu berücksichtigen (Art. 65 Abs. 5 KVV, Art. 12a Abs. 5 KLV). Die Zulassung des Impfstoffs für die Impfindikation durch Swissmedic ist Bedingung bei Aufnahme in die SL (Art. 65 Abs. 1 KVV).",
  ),
];

const MEDICAL_ORDER_CITATIONS = [
  excerpt(
    "D03",
    3,
    "§ 2.1 · Art. 4a Abs. 1bis",
    "In bestimmten Situationen übernimmt die OKP die Kosten für Impfungen durch Apothekerinnen und Apotheker nur auf ärztliche Anordnung.\n[…]\nVersicherte mit Immunschwäche (z.B. angeborene Immundefekte oder bei Krankheiten wie Leukämie, Lymphom, oder HIV oder bei immunsuppressiven Therapien wie Chemotherapie). Hier muss unter anderem der optimale Impfzeitpunkt ärztlich festgelegt werden.\n• Versicherte mit unbekanntem Impfstatus: wenn kein Impfausweis oder sonstige Dokumentation vorliegt, benötigt es eine medizinische Abklärung, eventuell Laboranalysen sowie deren Interpretation.",
  ),
  excerpt(
    "D03",
    4,
    "§ 2.1 · Art. 4a Abs. 1bis",
    "Schwangerschaft: Schwangere sind in der Schweiz engmaschig ärztlich betreut. Im Hinblick auf die Kohärenz der Versorgung sollen Impfungen bei Schwangeren ärztlich angeordnet werden.\n[…]\nPostexpositionelle Impfung: Diese ist nach Kontakt mit einer ansteckenden Person in gewissen Fällen empfohlen. Vorgängig sind eine medizinische Risikoabschätzung und gegebenenfalls weitere Massnahmen nötig. Ausnahme: Die Tetanus-Prophylaxe nach Verletzungen bei Personen mit vollständiger Grundimmunisierung kann ohne ärztliche Anordnung von Apothekerinnen und Apotheker zulasten OKP durchgeführt werden, zum Beispiel im Rahmen einer Wundversorgung in der Apotheke.\n• Nachholimpfungen der Grundimmunisierung gegen Diphtherie, Tetanus und/oder Poliomyelitis erfordern eine strukturierte medizinische Beurteilung des individuellen Impfstatus und der bisherigen Krankengeschichte.",
  ),
];

const CANTONAL_PRECEDENCE = excerpt("D04", 1, "Wichtig", "Es gelten übergeordnet immer die kantonalen Bestimmungen. Bitte wenden Sie sich bei Unsicherheiten an Ihren Kanton.");

interface CantonWorkbookSource {
  row: number;
  document: string;
  url: string;
  date: string;
  verification: string;
  firstRuleRow: number;
}

const CANTON_WORKBOOK_SOURCES: Record<string, CantonWorkbookSource> = cantonalSources;

const RULE_ROW_OFFSET: Record<VaccineKey, number> = {
  influenza: 0,
  covid19: 1,
  fsme: 2,
  herpes_zoster: 3,
  dt_dtpa: 4,
  pneumococcal: 5,
  meningococcal: 6,
  rsv: 7,
};

const PERMISSION_CELL = {
  Y: "Allowed",
  N: "Not in cantonal list",
  F: "Follow-up doses only",
};

const PRESCRIPTION_CELL = {
  Y: "No, if the canton's general conditions are met (see Cantons)",
  N: "Yes, doctor only",
  F: "Yes for the first dose (doctor)",
};

export function getVaccineCitations(key: VaccineKey): Citation[] {
  return VACCINE_CITATIONS[key];
}

export function getFederalCitations(includeMedicalOrders = false): Citation[] {
  return includeMedicalOrders
    ? [...FEDERAL_CITATIONS, ...MEDICAL_ORDER_CITATIONS]
    : FEDERAL_CITATIONS;
}

export function getCantonalPrecedenceCitation(): Citation {
  return CANTONAL_PRECEDENCE;
}

export function getCantonalCitation(canton: string, key: VaccineKey): Citation | undefined {
  const source = CANTON_WORKBOOK_SOURCES[canton];
  const rule = CANTONS[canton]?.rules[key];
  if (!source || !rule) return undefined;
  const row = source.firstRuleRow + RULE_ROW_OFFSET[key];
  return {
    ...CANTONAL_WORKBOOK,
    locator: `02_Cantonal_table.xlsx · Rules!E${row}:H${row} · ${rule.source ?? source.document} · ${rule.date ?? source.date}`,
    passage: [
      PERMISSION_CELL[rule.p],
      rule.minAge,
      PRESCRIPTION_CELL[rule.p],
      rule.note,
    ].filter((cell) => cell !== null).join("\n"),
    url: rule.url ?? source.url,
  };
}

export function getCantonalGeneralCitation(canton: string): Citation | undefined {
  const source = CANTON_WORKBOOK_SOURCES[canton];
  const conditions = CANTONS[canton]?.conditions;
  if (!source || !conditions) return undefined;
  return {
    ...CANTONAL_WORKBOOK,
    locator: `02_Cantonal_table.xlsx · Cantons!C${source.row} · ${source.document} · ${source.date}`,
    passage: conditions,
    url: source.url,
  };
}

export function hasCheckedCantonalConditions(canton: string): boolean {
  const source = CANTON_WORKBOOK_SOURCES[canton];
  return !!source && source.verification !== "Confirmed (pharmaSuisse only)";
}
