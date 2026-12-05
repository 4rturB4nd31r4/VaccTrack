import type { Lang, VaccineKey } from "@/types/contract";
import {
  localizeCantonalSourceName,
  localizeGeneralConditions,
  localizeVaccineNote,
  localizeWorkbookStatus,
} from "./cantonalTextL10n";
import { formatSourceReference, type SourceReference } from "./sourceLinks";

export type SourceKind = "D01" | "D02" | "D03" | "D04" | "D05" | "T01" | "other";

export interface SourceFieldItem {
  label: string;
  value: string;
}

export interface FormattedSource {
  kind: SourceKind;
  title: string;
  originalTitle: string | null;
  version: string;
  originalLang: "DE" | "EN" | null;
  summary: string | null;
  structuredFields: SourceFieldItem[];
  link: SourceReference | null;
  formattedOriginal: string;
}

const LOCALE_IDX: Record<Lang, 0 | 1 | 2 | 3> = { de: 0, fr: 1, en: 2, it: 3 };
const pick = (lang: Lang, tuple: readonly [string, string, string, string]): string =>
  tuple[LOCALE_IDX[lang]];

export function detectSourceKind(document: string): SourceKind {
  if (/Schweizerischer Impfplan/i.test(document)) return "D01";
  if (/Referenzdokument Prophylaktische Impfungen|KLV Art\.?\s*12a/i.test(document)) return "D02";
  if (/Kommentar zu den Änderungen der KLV|AS 2026 336/i.test(document)) return "D03";
  if (/Erlaubte Impfungen in der Apotheke nach Kantonen|pharmaSuisse/i.test(document)) return "D04";
  if (/Respiratorische Synzytial-Virus|BAG Bulletin 2026.*RSV|RSV.*Update 2026/i.test(document)) return "D05";
  if (/Cantonal table/i.test(document)) return "T01";
  return "other";
}

const T01_RULE_TITLE: readonly [string, string, string, string] = [
  "Kantonale Impfregel (Apotheke)",
  "Règle cantonale (vaccin en pharmacie)",
  "Cantonal Vaccine Rule (Pharmacy)",
  "Regola cantonale (vaccino in farmacia)",
];

const T01_CANTON_TITLE: readonly [string, string, string, string] = [
  "Kantonale Rahmenbedingungen (Apotheke)",
  "Conditions générales cantonales (pharmacie)",
  "Cantonal General Conditions (Pharmacy)",
  "Condizioni generali cantonali (farmacia)",
];

const DOC_TITLES: Record<Exclude<SourceKind, "other">, [string, string, string, string]> = {
  D01: [
    "Schweizerischer Impfplan 2026 (BAG / EKIF)",
    "Plan de vaccination suisse 2026 (OFSP / CFV)",
    "Swiss Vaccination Plan 2026 (FOPH / FCV)",
    "Calendario vaccinale svizzero 2026 (UFSP / CFV)",
  ],
  D02: [
    "Referenzdokument Prophylaktische Impfungen (KLV Art. 12a)",
    "Document de référence\u202f: vaccinations prophylactiques (art. 12a OPAS)",
    "Reference Document: Prophylactic Vaccinations (KLV Art. 12a)",
    "Documento di riferimento: vaccinazioni profilattiche (art. 12a OPre)",
  ],
  D03: [
    "BAG-Kommentar zu den Änderungen der KLV (AS 2026 336)",
    "Commentaire OFSP des modifications de l’OPAS (RO 2026 336)",
    "FOPH Commentary on KLV Amendments (AS 2026 336)",
    "Commento UFSP sulle modifiche dell’OPre (RU 2026 336)",
  ],
  D04: [
    "Erlaubte Impfungen in der Apotheke nach Kantonen (pharmaSuisse)",
    "Vaccinations autorisées en pharmacie par canton (pharmaSuisse)",
    "Vaccinations Allowed in Pharmacies by Canton (pharmaSuisse)",
    "Vaccinazioni consentite in farmacia per cantone (pharmaSuisse)",
  ],
  D05: [
    "BAG-Empfehlungen zur Impfung gegen RSV, Update 2026",
    "Recommandations OFSP de vaccination contre le VRS, mise à jour 2026",
    "FOPH RSV Vaccination Recommendations, Update 2026",
    "Raccomandazioni UFSP sulla vaccinazione VRS, aggiornamento 2026",
  ],
  T01: [
    "Kantonale Impftabelle (Apothekenbewilligungen)",
    "Tableau cantonal des vaccinations en pharmacie",
    "Cantonal Pharmacy Vaccination Table",
    "Tabella cantonale delle vaccinazioni in farmacia",
  ],
};

export function localizeVersionDate(raw: string, lang: Lang): string {
  const s = raw.trim();
  if (!s) return "";
  if (/Stand Februar 2026/i.test(s)) {
    return pick(lang, ["Stand Februar 2026", "État février 2026", "As of Feb 2026", "Stato febbraio 2026"]);
  }
  if (/Version of 01\.01\.2027/i.test(s)) {
    return pick(lang, ["Fassung 01.01.2027", "Version du 01.01.2027", "Version of 01.01.2027", "Versione del 01.01.2027"]);
  }
  if (/Amendment of 09\.06\.2026|Änderung vom 09\.06\.2026/i.test(s)) {
    return pick(lang, ["Änderung 09.06.2026", "Modification du 09.06.2026", "Amendment 09.06.2026", "Modifica del 09.06.2026"]);
  }
  if (/Stand 11\.11\.2026/i.test(s)) {
    return pick(lang, ["Stand 11.11.2026", "État 11.11.2026", "As of 11.11.2026", "Stato 11.11.2026"]);
  }
  if (/Published 29\.09\.2026/i.test(s)) {
    return pick(lang, ["Publiziert 29.09.2026", "Publié le 29.09.2026", "Published 29.09.2026", "Pubblicato il 29.09.2026"]);
  }
  if (/Freeze(?: date)? 02\.12\.2026/i.test(s)) {
    return pick(lang, ["Datenstand 02.12.2026", "Gel des données 02.12.2026", "Data freeze 02.12.2026", "Aggiornamento 02.12.2026"]);
  }
  return s;
}

const D01_SUMMARY: Record<VaccineKey, [string, string, string, string]> = {
  influenza: [
    "Jährliche Grippeimpfung empfohlen ab 65 Jahren, bei Risikofaktoren oder in der Schwangerschaft (vorzugsweise ab Mitte Oktober).",
    "Vaccination annuelle contre la grippe recommandée dès 65 ans, en cas de facteurs de risque ou pendant la grossesse (dès mi-octobre).",
    "Annual seasonal influenza vaccination recommended from age 65, with risk factors, or during pregnancy (preferably from mid-October).",
    "Vaccinazione antinfluenzale annuale raccomandata dai 65 anni, con fattori di rischio o in gravidanza (preferibilmente da metà ottobre).",
  ],
  covid19: [
    "Jährliche COVID-19-Impfung im Herbst/Winter für Personen ab 65 Jahren und Risikogruppen mit mindestens 6 Monaten Abstand zur letzten Dosis oder Infektion.",
    "Vaccination annuelle contre le COVID-19 en automne/hiver dès 65 ans et pour les groupes à risque, à au moins 6 mois de la dernière dose ou infection.",
    "Annual autumn/winter COVID-19 dose for adults aged 65+ and risk groups, at least 6 months after the last dose or confirmed infection.",
    "Dose annuale COVID-19 in autunno/inverno dai 65 anni e per i gruppi a rischio, ad almeno 6 mesi dall’ultima dose o infezione.",
  ],
  fsme: [
    "FSME-Grundimmunisierung mit 3 Dosen (0, 1 und 6–12 Monate) bei Aufenthalt in einem Risikogebiet; danach Auffrischung alle 10 Jahre.",
    "Primovaccination FSME en 3 doses (0, 1 et 6–12 mois) en cas de séjour en zone à risque, puis rappel tous les 10 ans.",
    "TBE primary series of 3 doses (0, 1, and 6–12 months) for exposure in a risk area, followed by a booster every 10 years.",
    "Vaccinazione di base FSME in 3 dosi (0, 1 e 6–12 mesi) con esposizione in zona a rischio, poi richiamo ogni 10 anni.",
  ],
  herpes_zoster: [
    "Empfohlen ab 65 Jahren (2 Dosen im Abstand von 2 Monaten) sowie ab 50 Jahren bei Immunschwäche (ab 18 Jahren bei schwerer Immunschwäche).",
    "Recommandé dès 65 ans (2 doses à 2 mois d’intervalle) et dès 50 ans en cas d’immunodéficience (dès 18 ans si sévère).",
    "Recommended from age 65 (2 doses, 2 months apart), from age 50 with immunodeficiency, or from age 18 with severe immunodeficiency.",
    "Raccomandato dai 65 anni (2 dosi a distanza di 2 mesi) e dai 50 anni con immunodeficienza (dai 18 anni se grave).",
  ],
  dt_dtpa: [
    "Nach vollständiger Grundimmunisierung: dT-Auffrischung alle 20 Jahre (Alter 25–64 bei Verabreichung) bzw. alle 10 Jahre (ab 65 oder bei Immundefizienz); Pertussis-Auffrischung mit 25 Jahren und in jeder Schwangerschaft.",
    "Après primovaccination complète\u202f: rappel dT tous les 20 ans (25–64 ans lors de la dose) ou tous les 10 ans (dès 65 ans ou immunodéficience)\u202f; rappel coqueluche à 25 ans et à chaque grossesse.",
    "After complete primary series: dT booster every 20 years (age 25–64 at dose) or every 10 years (age 65+ or immunodeficiency); pertussis booster at age 25 and in every pregnancy.",
    "Dopo vaccinazione di base completa: richiamo dT ogni 20 anni (25–64 anni alla dose) o ogni 10 anni (dai 65 anni o immunodeficienza); richiamo pertosse a 25 anni e in ogni gravidanza.",
  ],
  pneumococcal: [
    "Einmalige Konjugatimpfung (PCV20/PCV21) ab 65 Jahren oder bei Risikofaktoren; nach früherer PPV23-Dosis mindestens 12 Monate Abstand.",
    "Dose unique de vaccin conjugué (PCV20/PCV21) dès 65 ans ou en cas de facteurs de risque\u202f; intervalle minimal de 12 mois après PPV23.",
    "Single conjugate dose (PCV20/PCV21) from age 65 or with risk factors; minimum 12-month interval after prior PPV23.",
    "Dose unica di vaccino coniugato (PCV20/PCV21) dai 65 anni o con fattori di rischio; intervallo minimo di 12 mesi dopo PPV23.",
  ],
  meningococcal: [
    "Ergänzende Impfung für Jugendliche (11–15 Jahre, Nachholimpfung bis 19 Jahre): 1 Dosis MenACWY und 2 Dosen MenB; sowie bei spezifischen Risiken.",
    "Vaccination complémentaire des adolescents (11–15 ans, rattrapage jusqu’à 19 ans)\u202f: 1 dose MenACWY et 2 doses MenB, ainsi qu’en cas de risques spécifiques.",
    "Complementary vaccination for adolescents (ages 11–15, catch-up to 19): 1 dose MenACWY and 2 doses MenB, plus specific medical risk groups.",
    "Vaccinazione complementare per adolescenti (11–15 anni, recupero fino a 19 anni): 1 dose MenACWY e 2 dosi MenB, oltre a gruppi a rischio specifici.",
  ],
  rsv: [
    "Einzelne RSV-Dosis empfohlen ab 75 Jahren, für Risikogruppen (65–74 bzw. 18–64 Jahre mit sehr hohem Risiko) sowie in der Schwangerschaft (SSW 32–36).",
    "Dose unique contre le VRS recommandée dès 75 ans, pour les groupes à risque (65–74 ans ou 18–64 ans à très haut risque) et pendant la grossesse (SA 32–36).",
    "Single RSV dose recommended from age 75, for high-risk adults (65–74 or 18–64 with very high risk), and during pregnancy (GW 32–36).",
    "Dose unica contro il VRS raccomandata dai 75 anni, per i gruppi a rischio (65–74 o 18–64 anni ad altissimo rischio) e in gravidanza (SG 32–36).",
  ],
};

const D02_GENERAL_SUMMARY: [string, string, string, string] = [
  "Impfungen nach Art. 12a KLV und die zugehörige Beratung sind von der Franchise befreit (Selbstbehalt bleibt); keine OKP-Übernahme für Berufs- oder Reiseimpfungen.",
  "Les vaccinations selon l’art. 12a OPAS et le conseil associé sont exemptés de franchise (quote-part maintenue)\u202f; pas de prise en charge AOS pour indications professionnelles ou de voyage.",
  "Vaccinations under Art. 12a KLV and associated counselling are exempt from the deductible (co-payment remains); occupational and travel indications are not covered by OKP.",
  "Le vaccinazioni secondo l’art. 12a OPre e la relativa consulenza sono esenti da franchigia (resta la quota parte); nessuna copertura AOMS per indicazioni professionali o di viaggio.",
];

const D02_VACCINE_SUMMARY: Record<VaccineKey, [string, string, string, string]> = {
  influenza: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV für Personen ab 65 Jahren, Risikopersonen und Schwangere (1 Dosis pro Grippesaison).",
    "Prise en charge AOS selon l’art. 12a OPAS dès 65 ans, pour les personnes à risque et les femmes enceintes (1 dose par saison).",
    "OKP coverage under Art. 12a KLV for adults aged 65+, risk groups, and pregnant women (1 dose per flu season).",
    "Copertura AOMS secondo l’art. 12a OPre dai 65 anni, per persone a rischio e donne in gravidanza (1 dose per stagione).",
  ],
  covid19: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV für Personen ab 65 Jahren, Risikogruppen und Schwangere (1 Dosis im Herbst/Winter).",
    "Prise en charge AOS selon l’art. 12a OPAS dès 65 ans, pour les groupes à risque et les femmes enceintes (1 dose en automne/hiver).",
    "OKP coverage under Art. 12a KLV for adults aged 65+, risk groups, and pregnant women (1 autumn/winter dose).",
    "Copertura AOMS secondo l’art. 12a OPre dai 65 anni, per gruppi a rischio e donne in gravidanza (1 dose in autunno/inverno).",
  ],
  fsme: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV bei Wohnsitz oder Aufenthalt in einem FSME-Risikogebiet (Grundimmunisierung + Auffrischung alle 10 Jahre).",
    "Prise en charge AOS selon l’art. 12a OPAS en cas de domicile ou séjour en zone à risque FSME (primovaccination + rappel tous les 10 ans).",
    "OKP coverage under Art. 12a KLV for residents or visitors of TBE risk areas (primary series + 10-year booster).",
    "Copertura AOMS secondo l’art. 12a OPre per residenti o visitatori in zone a rischio FSME (ciclo di base + richiamo ogni 10 anni).",
  ],
  herpes_zoster: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV (nur für den adjuvantierten Subunit-Impfstoff) ab 65 Jahren bzw. ab 50 Jahren bei Immunschwäche (2 Dosen).",
    "Prise en charge AOS selon l’art. 12a OPAS (vaccin sous-unitaire adjuvanté uniquement) dès 65 ans ou dès 50 ans en cas d’immunodéficience (2 doses).",
    "OKP coverage under Art. 12a KLV (adjuvanted subunit vaccine only) from age 65, or from age 50 with immunodeficiency (2 doses).",
    "Copertura AOMS secondo l’art. 12a OPre (solo vaccino a subunità adiuvato) dai 65 anni o dai 50 anni con immunodeficienza (2 dosi).",
  ],
  dt_dtpa: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV für Auffrischungen nach Altersintervall (10 Jahre 16–24 & 65+, 20 Jahre 25–64); keine Übernahme zum reinen indirekten Schutz Dritter.",
    "Prise en charge AOS selon l’art. 12a OPAS pour les rappels selon l’âge (10 ans 16–24 et 65+, 20 ans 25–64)\u202f; non remboursé pour la seule protection indirecte de tiers.",
    "OKP coverage under Art. 12a KLV for age-based boosters (10y ages 16–24 & 65+, 20y ages 25–64); no coverage solely for indirect protection of others.",
    "Copertura AOMS secondo l’art. 12a OPre per i richiami in base all’età (10 anni 16–24 e 65+, 20 anni 25–64); esclusa la sola protezione indiretta di terzi.",
  ],
  pneumococcal: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV nur für Konjugatimpfstoffe (PCV) bei Risikopersonen ab 18 Jahren sowie für Personen ab 65 Jahren.",
    "Prise en charge AOS selon l’art. 12a OPAS uniquement pour les vaccins conjugués (PCV) chez les adultes à risque dès 18 ans et dès 65 ans.",
    "OKP coverage under Art. 12a KLV for conjugate vaccines (PCV) only in at-risk adults aged 18+ and adults aged 65+.",
    "Copertura AOMS secondo l’art. 12a OPre solo per vaccini coniugati (PCV) negli adulti a rischio dai 18 anni e dai 65 anni.",
  ],
  meningococcal: [
    "OKP-Kostenübernahme gemäss Art. 12a KLV für Jugendliche von 11 bis 19 Jahren (1 Dosis MenACWY, 2 Dosen MenB) und Risikopersonen.",
    "Prise en charge AOS selon l’art. 12a OPAS pour les jeunes de 11 à 19 ans (1 dose MenACWY, 2 doses MenB) et les personnes à risque.",
    "OKP coverage under Art. 12a KLV for adolescents aged 11–19 (1 dose MenACWY, 2 doses MenB) and medical risk groups.",
    "Copertura AOMS secondo l’art. 12a OPre per i giovani tra 11 e 19 anni (1 dose MenACWY, 2 dosi MenB) e le persone a rischio.",
  ],
  rsv: [
    "OKP-Kostenübernahme für RSV gilt gemäss BAG derzeit nur für die mütterliche Impfung in der Schwangerschaft, nicht für nicht-schwangere Erwachsene.",
    "Selon l’OFSP, la prise en charge AOS du VRS s’applique actuellement uniquement pendant la grossesse et non aux adultes hors grossesse.",
    "According to the FOPH, OKP coverage for RSV currently applies only during pregnancy, not for non-pregnant adults.",
    "Secondo l’UFSP, la copertura AOMS del VRS si applica attualmente solo in gravidanza e non agli adulti non in gravidanza.",
  ],
};

function localizedSummary(
  kind: SourceKind,
  vaccineKey: VaccineKey,
  passage: string,
  lang: Lang,
): string | null {
  if (kind === "D01") return pick(lang, D01_SUMMARY[vaccineKey]);
  if (kind === "D02") {
    if (/Franchise befreit|Spezialitätenliste|Art\.\s*65\s*Abs\.\s*5/i.test(passage)) {
      return pick(lang, D02_GENERAL_SUMMARY);
    }
    return pick(lang, D02_VACCINE_SUMMARY[vaccineKey]);
  }
  if (kind === "D03") {
    if (/Immunschwäche|unbekanntem Impfstatus|Schwangerschaft|Postexpositionelle|Nachholimpfungen/i.test(passage)) {
      return pick(lang, [
        "Ärztliche Anordnung für die OKP erforderlich bei Immunschwäche, unbekanntem Impfstatus ohne Ausweis, Schwangerschaft, Postexposition oder dT-Grundimmunisierung-Nachholimpfung.",
        "Ordonnance médicale requise par l’AOS en cas d’immunodéficience, de statut vaccinal inconnu sans carnet, de grossesse, de post-exposition ou de rattrapage de primovaccination dT.",
        "Medical order required for OKP coverage in immunodeficiency, unknown status without records, pregnancy, post-exposure, or dT primary-series catch-up.",
        "Prescrizione medica richiesta dall’AOMS in caso di immunodeficienza, stato sconosciuto senza libretto, gravidanza, post-esposizione o recupero del ciclo di base dT.",
      ]);
    }
    if (/Gestationsalter|32\s*0\/7/i.test(passage)) {
      return pick(lang, [
        "Präzisierung der Swissmedic-Zulassung für die RSV-Impfung in der Schwangerschaft (32 0/7 bis 36 0/7 SSW).",
        "Précision de l’autorisation Swissmedic pour la vaccination VRS pendant la grossesse (32 0/7 à 36 0/7 SA).",
        "Clarification of Swissmedic authorization window for maternal RSV vaccination (32 0/7 to 36 0/7 gestational weeks).",
        "Precisazione dell’omologazione Swissmedic per la vaccinazione VRS in gravidanza (32 0/7 – 36 0/7 SG).",
      ]);
    }
    return pick(lang, [
      "Die Kantone legen die erlaubten Apothekenimpfungen fest; für die OKP-Vergütung in der Apotheke gilt das Mindestalter von 16 Jahren.",
      "Les cantons fixent les vaccinations autorisées en pharmacie\u202f; l’âge minimal pour la prise en charge AOS en pharmacie est de 16 ans.",
      "Cantons define which vaccinations pharmacies may administer; OKP reimbursement in pharmacies requires a minimum age of 16.",
      "I cantoni definiscono le vaccinazioni autorizzate in farmacia; per il rimborso AOMS in farmacia vale l’età minima di 16 anni.",
    ]);
  }
  if (kind === "D04") {
    return pick(lang, [
      "Bei Abweichungen zwischen der pharmaSuisse-Übersicht und kantonalen Erlassen gelten immer die kantonalen Bestimmungen.",
      "En cas de divergence entre l’aperçu pharmaSuisse et les textes cantonaux, les dispositions cantonales prévalent toujours.",
      "Where the pharmaSuisse overview and cantonal regulations differ, cantonal rules always take precedence.",
      "In caso di divergenza tra la panoramica pharmaSuisse e i testi cantonali, prevalgono sempre le disposizioni cantonali.",
    ]);
  }
  if (kind === "D05") {
    if (/nicht vergütet/i.test(passage)) return pick(lang, D02_VACCINE_SUMMARY.rsv);
    return pick(lang, D01_SUMMARY.rsv);
  }
  return null;
}

const WORKBOOK_LABELS: Record<string, [string, string, string, string]> = {
  Canton: ["Kanton", "Canton", "Canton", "Cantone"],
  Vaccine: ["Impfung", "Vaccin", "Vaccine", "Vaccino"],
  "Pharmacist may vaccinate": ["Apotheken-Erlaubnis", "Autorisation pharmacie", "Pharmacy permission", "Autorizzazione farmacia"],
  "Min. age": ["Mindestalter", "Âge minimal", "Min. age", "Età minima"],
  "Prescription needed": ["Rezeptpflicht", "Ordonnance", "Prescription", "Prescrizione"],
  "Vaccine-specific note": ["Hinweis", "Remarque", "Note", "Nota"],
  "General conditions": ["Allgemeine Bedingungen", "Conditions générales", "General conditions", "Condizioni generali"],
  "pharmaSuisse 11.11.2026": ["pharmaSuisse (11.11.2026)", "pharmaSuisse (11.11.2026)", "pharmaSuisse (11.11.2026)", "pharmaSuisse (11.11.2026)"],
  Status: ["Prüfstatus", "Statut de vérification", "Verification status", "Stato di verifica"],
  Source: ["Kantonale Quelle", "Source cantonale", "Cantonal source", "Fonte cantonale"],
  "Source date": ["Stand Quelle", "Date de source", "Source date", "Data fonte"],
};

function localizeWorkbookValue(key: string, value: string, lang: Lang): string {
  const v = value.trim();
  if (/^Allowed$/i.test(v)) return pick(lang, ["Erlaubt", "Autorisé", "Allowed", "Consentito"]);
  if (/^Follow-up doses only$/i.test(v)) {
    return pick(lang, ["Nur Folgedosen", "Doses de suivi uniquement", "Follow-up doses only", "Solo dosi successive"]);
  }
  if (/^Not in cantonal list$/i.test(v)) {
    return pick(lang, ["Nicht auf kantonaler Liste", "Hors liste cantonale", "Not in cantonal list", "Non nella lista cantonale"]);
  }
  if (key === "Status") {
    return localizeWorkbookStatus(v, lang) ?? v;
  }
  if (key === "General conditions") {
    return localizeGeneralConditions(v, lang);
  }
  if (key === "Vaccine-specific note") {
    return localizeVaccineNote(v, lang);
  }
  if (key === "Source") {
    return localizeCantonalSourceName(v, lang);
  }
  if (/^No, if the canton's general conditions are met/i.test(v)) {
    return pick(lang, [
      "Nein, sofern kantonale Bedingungen erfüllt sind",
      "Non, si les conditions générales cantonales sont remplies",
      "No, if cantonal general conditions are met",
      "No, se sono soddisfatte le condizioni generali cantonali",
    ]);
  }
  if (/^Yes, doctor only$/i.test(v)) {
    return pick(lang, ["Ja, nur ärztlich", "Oui, médecin uniquement", "Yes, doctor only", "Sì, solo medico"]);
  }
  if (/^Yes for the first dose/i.test(v)) {
    return pick(lang, [
      "Ja für die Erstdosis (Ärztin/Arzt)",
      "Oui pour la première dose (médecin)",
      "Yes for the first dose (doctor)",
      "Sì per la prima dose (medico)",
    ]);
  }
  if (key === "Min. age" && /^\d+$/.test(v)) {
    return pick(lang, [`${v} Jahre`, `${v} ans`, `${v} years`, `${v} anni`]);
  }
  return v;
}

/** Parse structured `Header: Value` cantonal workbook passages into localized key-value fields + clean link. */
export function parseCantonalWorkbookPassage(
  passage: string,
  lang: Lang,
): { fields: SourceFieldItem[]; link: SourceReference | null } | null {
  const lines = passage.split("\n").map((line) => line.trim()).filter(Boolean);
  const parsed = new Map<string, string>();
  for (const line of lines) {
    const match = /^([A-Za-z0-9 .\-/]+):\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!.trim();
    const val = match[2]!.trim();
    if (val && val !== "(empty)") parsed.set(key, val);
  }
  if (!parsed.has("Canton") && !parsed.has("Pharmacist may vaccinate") && !parsed.has("General conditions")) {
    return null;
  }

  const fields: SourceFieldItem[] = [];
  const cantonCode = parsed.get("Canton");
  const cantonName = parsed.get("Canton name");
  if (cantonCode) {
    fields.push({
      label: pick(lang, WORKBOOK_LABELS.Canton!),
      value: cantonName ? `${cantonCode} · ${cantonName}` : cantonCode,
    });
  }

  const orderedKeys = [
    "Pharmacist may vaccinate",
    "Min. age",
    "Prescription needed",
    "General conditions",
    "Vaccine-specific note",
    "Source",
    "Source date",
    "Status",
  ];
  for (const key of orderedKeys) {
    const rawVal = parsed.get(key);
    if (!rawVal) continue;
    const labelTuple = WORKBOOK_LABELS[key];
    if (!labelTuple) continue;
    fields.push({
      label: pick(lang, labelTuple),
      value: localizeWorkbookValue(key, rawVal, lang),
    });
  }

  const rawUrl = parsed.get("Source URL");
  const link = rawUrl && /^https?:\/\//i.test(rawUrl) ? formatSourceReference(rawUrl, lang) : null;
  return { fields, link };
}

/** Detect a persistent multi-space vertical gutter in a two-column pdftotext -layout page. */
function findTwoColumnGutter(lines: string[]): number | null {
  const wideLines = lines.filter((line) => line.length >= 60);
  if (wideLines.length < 6) return null;

  const maxLen = Math.max(...wideLines.map((line) => line.length));
  if (maxLen < 85) return null;

  let bestCol = -1;
  let bestScore = 0;

  for (let col = Math.floor(maxLen * 0.35); col <= Math.floor(maxLen * 0.72); col++) {
    let bothSides = 0;
    let emptyAtCol = 0;
    for (const line of wideLines) {
      const slice = line.slice(Math.max(0, col - 1), col + 2);
      const isBlank = slice.trim().length === 0;
      if (isBlank) emptyAtCol++;
      const leftHasText = line.slice(0, col).trim().length > 0;
      const rightHasText = line.slice(col + 1).trim().length > 0;
      if (isBlank && leftHasText && rightHasText) bothSides++;
    }
    const emptyRatio = emptyAtCol / wideLines.length;
    const bothRatio = bothSides / wideLines.length;
    if (emptyRatio >= 0.85 && bothRatio >= 0.3 && bothSides > bestScore) {
      bestScore = bothSides;
      bestCol = col;
    }
  }
  return bestCol >= 0 ? bestCol : null;
}

function cleanColumnLines(rawLines: string[]): string {
  // Trim outer blank lines
  let start = 0;
  let end = rawLines.length;
  while (start < end && !rawLines[start]!.trim()) start++;
  while (end > start && !rawLines[end - 1]!.trim()) end--;
  const slice = rawLines.slice(start, end);
  if (slice.length === 0) return "";

  // Strip running PDF page headers & standalone page numbers
  const stripped = slice.filter((line, idx) => {
    const trimmed = line.trim();
    if (idx < 4 && /^(?:Bundesamt für Gesundheit|Schweizerischer Impfplan 2026|\d{1,2}\/\d{1,2}\/\d{2},\s+\d{1,2}:\d{2}\s+[AP]M\b)/i.test(trimmed)) {
      return false;
    }
    if (idx === slice.length - 1 && /^\d{1,3}$/.test(trimmed)) return false;
    return true;
  });

  // Dedent common left margin
  const indents = stripped
    .filter((line) => line.trim().length > 0)
    .map((line) => /^ */.exec(line)![0].length);
  const minIndent = indents.length > 0 ? Math.min(...indents) : 0;
  const dedented = stripped.map((line) => (line.length >= minIndent ? line.slice(minIndent) : line).trimEnd());

  // Reflow wrapped lines into paragraphs while preserving bullets, numbered items, headings, and table rows
  const paragraphs: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) paragraphs.push(current.trim());
    current = "";
  };

  for (const rawLine of dedented) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    // Format 2-column table lines separated by 4+ internal spaces cleanly
    const normalizedLine = line.replace(/\s{4,}/g, " — ");
    const startsNewBlock = /^(?:[•●▪–—-]\s|\d+\.\s|[a-z]\)\s|\d+\)\s|§\s|\[\.\.\.\]|\[…\])/i.test(normalizedLine);
    if (startsNewBlock || normalizedLine.includes(" — ")) {
      flush();
      current = normalizedLine;
      if (normalizedLine.includes(" — ")) flush();
      continue;
    }
    if (!current) {
      current = normalizedLine;
    } else if (/[\p{Ll}]-$/u.test(current) && /^\p{Ll}/u.test(normalizedLine)) {
      // Rejoin soft PDF hyphenation (e.g. "er-" + "höhten" -> "erhöhten")
      current = current.slice(0, -1) + normalizedLine;
    } else {
      current = `${current} ${normalizedLine}`;
    }
  }
  flush();

  return paragraphs.join("\n\n").replace(/[ \t]{2,}/g, " ").trim();
}

/** Format raw pdftotext -layout passages into clean, readable single-column paragraphs without mutating API provenance. */
export function formatPdfPassage(passage: string): string {
  const rawLines = passage.replace(/\r\n/g, "\n").split("\n");
  // Drop top running headers before gutter detection so title lines don't skew column width
  const bodyLines = rawLines.filter((line, idx) => {
    const trimmed = line.trim();
    if (idx < 4 && /^(?:Bundesamt für Gesundheit|Schweizerischer Impfplan 2026|\d{1,2}\/\d{1,2}\/\d{2},\s+\d{1,2}:\d{2}\s+[AP]M\b)/i.test(trimmed)) {
      return false;
    }
    return true;
  });

  const gutter = findTwoColumnGutter(bodyLines);
  if (gutter !== null) {
    const left = cleanColumnLines(bodyLines.map((line) => line.slice(0, gutter)));
    const right = cleanColumnLines(bodyLines.map((line) => line.slice(gutter)));
    return [left, right].filter(Boolean).join("\n\n");
  }
  return cleanColumnLines(bodyLines);
}

/** Prepare deduplicated, localized, readable source items for the Official Sources drawer. */
export function formatOfficialSources(
  sources: readonly { document: string; version_date: string; passage: string }[],
  vaccineKey: VaccineKey,
  lang: Lang,
): FormattedSource[] {
  const byGroup = new Map<string, FormattedSource>();
  const out: FormattedSource[] = [];

  for (const source of sources) {
    const kind = detectSourceKind(source.document);
    const workbook = kind === "T01" ? parseCantonalWorkbookPassage(source.passage, lang) : null;
    const isCantonGeneralRow = Boolean(
      workbook &&
        !/^Pharmacist may vaccinate:/im.test(source.passage) &&
        /^General conditions:/im.test(source.passage),
    );
    const title =
      kind === "other"
        ? source.document
        : kind === "T01" && workbook
          ? pick(lang, isCantonGeneralRow ? T01_CANTON_TITLE : T01_RULE_TITLE)
          : pick(lang, DOC_TITLES[kind]);
    const originalTitle = source.document !== title ? source.document : null;
    const version = localizeVersionDate(source.version_date, lang);
    const originalLang: "DE" | "EN" | null =
      kind === "T01" ? "EN" : kind === "other" ? null : "DE";

    const summary = workbook ? null : localizedSummary(kind, vaccineKey, source.passage, lang);
    const formattedOriginal = workbook ? "" : formatPdfPassage(source.passage);

    if (workbook) {
      const dedupeKey = `${kind}|${title}|${JSON.stringify(workbook.fields)}`;
      if (byGroup.has(dedupeKey)) continue;
      const item: FormattedSource = {
        kind,
        title,
        originalTitle,
        version,
        originalLang,
        summary,
        structuredFields: workbook.fields,
        link: workbook.link,
        formattedOriginal: "",
      };
      byGroup.set(dedupeKey, item);
      out.push(item);
      continue;
    }

    const groupKey = `${kind}|${title}|${version}|${summary ?? ""}`;
    const existing = byGroup.get(groupKey);
    if (existing) {
      if (formattedOriginal && !existing.formattedOriginal.includes(formattedOriginal)) {
        existing.formattedOriginal = existing.formattedOriginal
          ? `${existing.formattedOriginal}\n\n———\n\n${formattedOriginal}`
          : formattedOriginal;
      }
      continue;
    }

    const item: FormattedSource = {
      kind,
      title,
      originalTitle,
      version,
      originalLang,
      summary,
      structuredFields: [],
      link: null,
      formattedOriginal,
    };
    byGroup.set(groupKey, item);
    out.push(item);
  }
  return out;
}
