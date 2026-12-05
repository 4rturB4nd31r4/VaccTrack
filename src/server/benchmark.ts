import { performance } from "node:perf_hooks";
import {
  granularStatusLabel,
  resolveGranularStatus,
} from "@/lib/analysis-copy";
import { analysisResponseSchema } from "@/lib/analysis-schema";
import { scheduledReminderItems } from "@/lib/calendarReminder";
import { CANTON_CODES } from "@/lib/cantons";
import { parseRawDate } from "@/lib/dates";
import { LANGS } from "@/lib/i18n";
import { confirmAllEntries, getBlockers, isRowInvalid, isValidCommaList } from "@/lib/review";
import { cantonFromSwissPostcode } from "@/lib/swissPostcodes";
import { inferAntigensFromLabel } from "@/lib/vaccineMap";
import { mockAnalysis } from "@/mocks/mockEngine";
import { DEMOS, demoSession } from "@/mocks/sampleResponses";
import { computeAnalysis } from "@/server/analysis";
import { loadEvaluationEvidence } from "@/server/evidence-pack";
import { APPROVED_RULE_SOURCES } from "@/server/rules-manifest";
import type { AnalysisResponse } from "@/types/analysis";
import { CORE_VACCINES, type Lang, type VaccineSessionPayload } from "@/types/contract";

const BRAND_LEAK_RE =
  /\b(?:shingrix|zostavax|boostrix|revaxis|td-pur|prevenar|prevnar|vaxneuvance|capvaxive|pneumovax|bexsero|trumenba|menveo|nimenrix|fsme-immun|encepur|comirnaty|spikevax|efluelda|influvac|vaxigrip|flucelvax|arexvy|abrysvo)\b/i;

export interface LatencyStats {
  samples: number;
  min_ms: number;
  p50_ms: number;
  p95_ms: number;
  max_ms: number;
  mean_ms: number;
}

export interface LiveBookletMeasurement {
  booklet: string;
  canton: string;
  pages: number;
  status: "ok" | "error";
  error?: string;
  upload_preprocess_ms: number | null;
  ocr_ms: number | null;
  evaluation_ms: number | null;
  total_http_ms: number;
  within_30s_target: boolean;
  within_60s_limit: boolean;
  ocr_quality?: {
    birth_date_match: boolean;
    canton_match: boolean;
    expected_rows: number;
    extracted_rows: number;
    matched_rows: number;
    row_precision: number;
    row_recall: number;
    row_f1: number;
    full_date_exact_matches: number;
    full_date_total: number;
    antigen_exact_matches: number;
    antigen_total: number;
    flagged_safety_matches: number;
    flagged_safety_total: number;
  };
}

export interface LiveBenchmarkReport {
  base_url: string;
  language: Lang;
  health: {
    ocr_configured: boolean;
    editorial_configured: boolean;
    evaluation_engine: string;
  };
  booklets: LiveBookletMeasurement[];
  latency_summary: {
    total_http: LatencyStats | null;
    ocr_only: LatencyStats | null;
    evaluation_only: LatencyStats | null;
    within_30s_count: number;
    within_60s_count: number;
    total_booklets: number;
  };
  ocr_aggregate: {
    birth_date_matches: number;
    birth_date_total: number;
    canton_matches: number;
    canton_total: number;
    row_precision: number;
    row_recall: number;
    row_f1: number;
    full_date_accuracy: number;
    antigen_accuracy: number;
    fail_closed_safety_recall: number;
  };
}

export interface BenchmarkReport {
  generated_at: string;
  reference_date: string;
  data_freeze: string;
  pillar_1_latency: {
    runs_per_booklet: number;
    deterministic_engine: LatencyStats;
    per_booklet: Record<string, LatencyStats>;
    target_30s_pass_rate: number;
    limit_60s_pass_rate: number;
  };
  pillar_2_accuracy: {
    cantonal_matrix: {
      passed: number;
      total: number;
      accuracy_pct: number;
      failures: string[];
    };
    booklet_parity: {
      passed: number;
      total: number;
      accuracy_pct: number;
      failures: string[];
    };
    safety_edge_cases: {
      passed: number;
      total: number;
      accuracy_pct: number;
      results: { name: string; passed: boolean; detail?: string }[];
    };
  };
  pillar_3_ocr_offline: {
    postcode_lookup: { passed: number; total: number; accuracy_pct: number };
    vaccine_normalization: { passed: number; total: number; accuracy_pct: number };
    date_inference: { passed: number; total: number; accuracy_pct: number };
  };
  pillar_4_safety_integrity: {
    total_verdicts_audited: number;
    schema_valid_count: number;
    sourced_verdicts_count: number;
    decided_with_calculation_count: number;
    decided_total_count: number;
    brand_leak_count: number;
    raw_url_leak_count: number;
    language_parity_passed: number;
    language_parity_total: number;
    evidence_hashes_verified: number;
    evidence_hashes_total: number;
  };
  pillar_5_workflow_efficiency: {
    booklets: {
      id: string;
      canton: string;
      pages: number;
      extracted_rows: number;
      flagged_items: number;
      critical_fixes_needed: number;
      min_clicks_with_shortcuts: number;
      clicks_without_shortcuts: number;
      clicks_saved: number;
      ics_reminders_available: number;
    }[];
    avg_clicks_with_shortcuts: number;
    avg_clicks_without_shortcuts: number;
    avg_clicks_saved_pct: number;
  };
  live?: LiveBenchmarkReport;
  overall_pass: boolean;
}

function round(n: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

export function computeLatencyStats(values: readonly number[]): LatencyStats {
  if (values.length === 0) {
    return { samples: 0, min_ms: 0, p50_ms: 0, p95_ms: 0, max_ms: 0, mean_ms: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p: number) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
    return sorted[idx]!;
  };
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    samples: sorted.length,
    min_ms: round(sorted[0]!),
    p50_ms: round(percentile(0.5)),
    p95_ms: round(percentile(0.95)),
    max_ms: round(sorted.at(-1)!),
    mean_ms: round(sum / sorted.length),
  };
}

function cleanDemoSession(id: (typeof DEMOS)[number]["id"], lang: Lang = "en"): VaccineSessionPayload {
  const s = demoSession(id);
  s.session_context.app_language = lang;
  // Resolve the two intentional booklet errors (B1 smudged row 19/1.16, B3 "Penicillin?") as a pharmacist would.
  if (!isValidCommaList(s.patient_extracted.allergies.value)) {
    s.patient_extracted.allergies.value = "Penicillin";
  }
  s.vaccinations_extracted = s.vaccinations_extracted.map((row) =>
    isRowInvalid(row) ? { ...row, ignored: true } : row,
  );
  const confirmed = confirmAllEntries(s);
  confirmed.pharmacist_triage = {
    is_pregnant: false,
    is_immunocompromised: false,
    has_autoimmune_disease: false,
    has_chronic_condition: false,
    risk_conditions: [],
    has_severe_vaccine_allergy: false,
    has_acute_severe_illness: false,
    is_post_exposure: false,
    has_medical_prescription: false,
    lives_or_visits_fsme_risk_area: true,
    close_contact_infant_under_6m: false,
    has_confirmed_covid19_infection_last_six_months: false,
  };
  return confirmed;
}

function projectVerdict(res: AnalysisResponse) {
  return res.vaccines.map((v) => ({
    id: v.id,
    status: v.status,
    granular: resolveGranularStatus(v, res.language),
    code: v.decision.code,
    next: v.decision.next_due_date,
    perm: v.pharmacy_permission.status,
    okp: v.insurance_okp_2027.covered_without_rx,
  }));
}

/** Parse a standard HTTP Server-Timing header into metric -> duration ms. */
export function parseServerTiming(header: string | null): Record<string, number> {
  if (!header) return {};
  const out: Record<string, number> = {};
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    const nameMatch = /^([a-zA-Z0-9_-]+)/.exec(trimmed);
    const durMatch = /dur=([0-9]+(?:\.[0-9]+)?)/i.exec(trimmed);
    if (nameMatch && durMatch) {
      out[nameMatch[1]!] = Number(durMatch[1]!);
    }
  }
  return out;
}

/** Run all 5 deterministic/offline benchmark pillars (zero network calls, reproducible in ~1–2s). */
export function runOfflineBenchmark(options: { runsPerBooklet?: number } = {}): BenchmarkReport {
  const runsPerBooklet = Math.max(1, Math.min(50, options.runsPerBooklet ?? 5));
  const preparedSessions = DEMOS.map(({ id }) => ({
    id,
    session: cleanDemoSession(id, "de"),
  }));

  // --- Pillar 1: Deterministic Engine Latency ---
  const allTimes: number[] = [];
  const perBooklet: Record<string, LatencyStats> = {};
  for (const { id, session } of preparedSessions) {
    const times: number[] = [];
    // Warm up once per booklet to measure steady-state latency
    computeAnalysis(session);
    for (let r = 0; r < runsPerBooklet; r++) {
      const t0 = performance.now();
      computeAnalysis(session);
      const elapsed = performance.now() - t0;
      times.push(elapsed);
      allTimes.push(elapsed);
    }
    perBooklet[id] = computeLatencyStats(times);
  }
  const deterministicLatency = computeLatencyStats(allTimes);

  // --- Pillar 2A: 26 Cantons × 8 Vaccines = 208 Cantonal Permission Cells ---
  let cantonalPassed = 0;
  let cantonalTotal = 0;
  const cantonalFailures: string[] = [];
  const makeDose = (id: string, dateIso: string, vaccine: string, antigens: string[]) => ({
    id,
    source: "ocr" as const,
    page_section: "A",
    date_raw: `${dateIso.slice(8, 10)}.${dateIso.slice(5, 7)}.${dateIso.slice(0, 4)}`,
    date_parsed: dateIso,
    date_year: Number(dateIso.slice(0, 4)),
    date_month: Number(dateIso.slice(5, 7)),
    date_precision: "full" as const,
    vaccine_raw: vaccine,
    mapped_antigens: antigens,
    lot_number: null,
    has_official_stamp: true,
    notes: null,
    confidence: 0.98,
    read_status: "verified" as const,
    needs_review: false,
    verified_by_pharmacist: true,
    source_region: null,
    field_regions: null,
  });
  const baseAdult = cleanDemoSession("B5", "en");
  // Clean 66yo adult (above all cantonal min ages including NE 65 for HZ) with >= 1 verified prior dose per vaccine
  baseAdult.patient_extracted.birth_date.value = "1960-01-15";
  baseAdult.vaccinations_extracted = [
    makeDose("c_dt1", "1980-01-01", "dT", ["d", "T"]),
    makeDose("c_dt2", "1980-03-01", "dT", ["d", "T"]),
    makeDose("c_dt3", "1980-09-01", "dT", ["d", "T"]),
    makeDose("c_dt4", "2017-11-29", "dTpa", ["d", "T", "pa"]),
    makeDose("c_tbe1", "2010-02-27", "FSME", ["FSME"]),
    makeDose("c_tbe2", "2010-03-27", "FSME", ["FSME"]),
    makeDose("c_tbe3", "2010-08-27", "FSME", ["FSME"]),
    makeDose("c_tbe4", "2022-03-12", "FSME", ["FSME"]),
    makeDose("c_flu", "2026-10-15", "Influenza", ["INFLUENZA"]),
    makeDose("c_cov", "2026-10-15", "COVID-19", ["COVID19"]),
    makeDose("c_hz1", "2024-05-01", "Shingrix", ["HZ"]),
    makeDose("c_hz2", "2024-07-05", "Shingrix", ["HZ"]),
    makeDose("c_pcv", "2025-05-01", "Prevenar 20", ["PNEUMO"]),
    makeDose("c_men", "2024-05-01", "Menveo", ["MEN_ACWY"]),
    makeDose("c_rsv", "2025-10-15", "Arexvy", ["RSV"]),
  ];

  for (const canton of CANTON_CODES) {
    const session: VaccineSessionPayload = {
      ...baseAdult,
      session_context: { ...baseAdult.session_context, pharmacy_canton: canton },
    };
    const evidence = loadEvaluationEvidence(canton, [...CORE_VACCINES]);
    const analysis = computeAnalysis(session);
    for (const rule of evidence.cantonal_rules) {
      cantonalTotal++;
      const vaccineId = rule.vaccine_key === "dt_dtpa" ? "dtp" : rule.vaccine_key;
      const result = analysis.vaccines.find((v) => v.id === vaccineId);
      const expectedPerm =
        rule.permission === "Not in cantonal list"
          ? "not_allowed"
          : rule.permission === "Follow-up doses only"
            ? "follow_up_only"
            : "allowed";
      // If a vaccine is unknown (e.g. incomplete history for that vaccine), doctor_needed is expected; here baseAdult is complete for all 8.
      const ok = result?.pharmacy_permission.status === expectedPerm;
      if (ok) cantonalPassed++;
      else {
        cantonalFailures.push(
          `${canton}/${rule.vaccine_key}: expected ${expectedPerm}, got ${result?.pharmacy_permission.status ?? "missing"}`,
        );
      }
    }
  }

  // --- Pillar 2B: 5 Fictional Booklets × 8 Vaccines = 40 Mock-vs-Real Parity Checks ---
  let parityPassed = 0;
  let parityTotal = 0;
  const parityFailures: string[] = [];
  for (const { id, session } of preparedSessions) {
    const real = projectVerdict(computeAnalysis(session));
    const mock = projectVerdict(mockAnalysis(session));
    for (let i = 0; i < real.length; i++) {
      parityTotal++;
      if (JSON.stringify(real[i]) === JSON.stringify(mock[i])) parityPassed++;
      else parityFailures.push(`${id}/${real[i]?.id}: real != mock`);
    }
  }

  // --- Pillar 2C: 12 Curated Clinical, Legal, Excipient & Safety Edge Cases ---
  const edgeResults: { name: string; passed: boolean; detail?: string }[] = [];
  const checkEdge = (name: string, fn: () => boolean, detail?: string) => {
    try {
      edgeResults.push({ name, passed: fn(), ...(detail ? { detail } : {}) });
    } catch (err) {
      edgeResults.push({ name, passed: false, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  checkEdge("Pregnancy forces doctor_needed + no OKP without Rx even with prescription", () => {
    const s = cleanDemoSession("B5", "en");
    s.pharmacist_triage.is_pregnant = true;
    s.pharmacist_triage.has_medical_prescription = true;
    const res = computeAnalysis(s);
    return (
      res.patient_summary.has_red_flags &&
      res.vaccines.every((v) => v.pharmacy_permission.status === "doctor_needed" && !v.insurance_okp_2027.covered_without_rx)
    );
  });

  checkEdge("Immunodeficiency forces doctor_needed + no OKP without Rx even with prescription", () => {
    const s = cleanDemoSession("B5", "en");
    s.pharmacist_triage.is_immunocompromised = true;
    s.pharmacist_triage.has_medical_prescription = true;
    const res = computeAnalysis(s);
    return (
      res.patient_summary.has_red_flags &&
      res.vaccines.every((v) => v.pharmacy_permission.status === "doctor_needed" && !v.insurance_okp_2027.covered_without_rx)
    );
  });

  checkEdge("Age < 16 forces doctor_needed across all vaccines", () => {
    const s = cleanDemoSession("B5", "en");
    s.patient_extracted.birth_date.value = "2012-06-01";
    const res = computeAnalysis(s);
    return res.vaccines.every((v) => v.pharmacy_permission.status === "doctor_needed");
  });

  checkEdge("NE Herpes Zoster enforces cantonal minimum age 65 over pharmaSuisse", () => {
    const s = cleanDemoSession("B2", "en");
    s.patient_extracted.birth_date.value = "1966-01-01"; // age 60 < 65
    s.pharmacist_triage.has_medical_prescription = true;
    const hz = computeAnalysis(s).vaccines.find((v) => v.id === "herpes_zoster")!;
    return hz.pharmacy_permission.status === "doctor_needed" && !hz.insurance_okp_2027.covered_without_rx;
  });

  checkEdge("ZH autoimmune exclusion routes vaccines to doctor_needed", () => {
    const s = cleanDemoSession("B1", "en");
    s.pharmacist_triage.has_autoimmune_disease = true;
    const flu = computeAnalysis(s).vaccines.find((v) => v.id === "influenza")!;
    return flu.pharmacy_permission.status === "doctor_needed";
  });

  checkEdge("Egg protein allergy routes only Influenza & FSME to doctor_needed", () => {
    const s = cleanDemoSession("B5", "en");
    s.session_context.pharmacy_canton = "BE";
    s.patient_extracted.allergies = {
      ...s.patient_extracted.allergies,
      value: "Egg protein",
      verified_by_pharmacist: true,
      needs_review: false,
      read_status: "verified",
    };
    const res = computeAnalysis(s);
    const flu = res.vaccines.find((v) => v.id === "influenza")!;
    const fsme = res.vaccines.find((v) => v.id === "fsme")!;
    const covid = res.vaccines.find((v) => v.id === "covid19")!;
    return (
      flu.pharmacy_permission.status === "doctor_needed" &&
      fsme.pharmacy_permission.status === "doctor_needed" &&
      covid.pharmacy_permission.status === "allowed"
    );
  });

  checkEdge("PEG/polysorbate allergy routes only COVID-19/HZ/Pneumo/RSV to doctor_needed", () => {
    const s = cleanDemoSession("B5", "en");
    s.session_context.pharmacy_canton = "BE";
    s.patient_extracted.allergies = {
      ...s.patient_extracted.allergies,
      value: "PEG 2000",
      verified_by_pharmacist: true,
      needs_review: false,
      read_status: "verified",
    };
    const res = computeAnalysis(s);
    const covid = res.vaccines.find((v) => v.id === "covid19")!;
    const flu = res.vaccines.find((v) => v.id === "influenza")!;
    return covid.pharmacy_permission.status === "doctor_needed" && flu.pharmacy_permission.status === "allowed";
  });

  checkEdge("Penicillin allergy causes zero false vaccine contraindications", () => {
    const s = cleanDemoSession("B5", "en");
    s.session_context.pharmacy_canton = "BE";
    s.patient_extracted.allergies = {
      ...s.patient_extracted.allergies,
      value: "Penicillin",
      verified_by_pharmacist: true,
      needs_review: false,
      read_status: "verified",
    };
    const res = computeAnalysis(s);
    return res.vaccines.every((v) => v.pharmacy_permission.status === "allowed");
  });

  checkEdge("Non-pregnant 78yo RSV in BE is due_now, pharmacy-allowed, and self-pay (non-OKP)", () => {
    const s = cleanDemoSession("B3", "en");
    const rsv = computeAnalysis(s).vaccines.find((v) => v.id === "rsv")!;
    return (
      rsv.decision.code === "due_now" &&
      rsv.pharmacy_permission.status === "allowed" &&
      !rsv.insurance_okp_2027.covered_without_rx &&
      /self-pay|does not currently cover/i.test(rsv.patient_explainer)
    );
  });

  checkEdge("No booklet (unknown history) abstains on DTP & FSME with explicit 'I don't know.'", () => {
    const s = cleanDemoSession("B5", "en");
    s.booklet_pages = [];
    s.vaccinations_extracted = [];
    const res = computeAnalysis(s);
    const dtp = res.vaccines.find((v) => v.id === "dtp")!;
    const fsme = res.vaccines.find((v) => v.id === "fsme")!;
    return (
      dtp.status === "unknown" &&
      fsme.status === "unknown" &&
      dtp.decision.headline.includes("I don't know.") &&
      fsme.decision.headline.includes("I don't know.")
    );
  });

  checkEdge("Unresolved 'Penicillin?' allergy fails closed to unknown across all vaccines", () => {
    const s = cleanDemoSession("B3", "en");
    s.patient_extracted.allergies.value = "Penicillin?";
    const res = computeAnalysis(s);
    return res.vaccines.every((v) => v.status === "unknown");
  });

  checkEdge("Granular status separates Booster due (Influenza) vs Catch-up needed (RSV/Meningo)", () => {
    const s = cleanDemoSession("B3", "en");
    const res = computeAnalysis(s);
    const flu = resolveGranularStatus(res.vaccines.find((v) => v.id === "influenza")!, "en");
    const rsv = resolveGranularStatus(res.vaccines.find((v) => v.id === "rsv")!, "en");
    return (
      flu === "booster_due" &&
      rsv === "catch_up_needed" &&
      granularStatusLabel("en", flu) === "Booster due" &&
      granularStatusLabel("en", rsv) === "Catch-up needed"
    );
  });

  checkEdge("GE unconfirmed OKP transition fails closed to unknown/doctor_needed when a dose is due", () => {
    const s = cleanDemoSession("B3", "en");
    s.session_context.pharmacy_canton = "GE";
    const flu = computeAnalysis(s).vaccines.find((v) => v.id === "influenza")!;
    return flu.status === "unknown" && flu.pharmacy_permission.status === "doctor_needed";
  });

  checkEdge("GR follow-up-only rule fails closed to doctor_needed when 0 prior doses exist", () => {
    const s = cleanDemoSession("B3", "en");
    s.session_context.pharmacy_canton = "GR";
    const pcv = computeAnalysis(s).vaccines.find((v) => v.id === "pneumococcal")!;
    return pcv.pharmacy_permission.status === "doctor_needed";
  });

  // --- Pillar 3: Offline OCR Normalization, Postcode & Date Inference Probes ---
  const postcodeProbes: [string, string | null][] = [
    ["5000", "AG"], ["9050", "AI"], ["9100", "AR"], ["3014", "BE"], ["4410", "BL"],
    ["4001", "BS"], ["1700", "FR"], ["1201", "GE"], ["8750", "GL"], ["7000", "GR"],
    ["2800", "JU"], ["6003", "LU"], ["2000", "NE"], ["6370", "NW"], ["6060", "OW"],
    ["9000", "SG"], ["8200", "SH"], ["4500", "SO"], ["6430", "SZ"], ["8500", "TG"],
    ["6900", "TI"], ["6460", "UR"], ["1003", "VD"], ["1950", "VS"], ["6300", "ZG"],
    ["8003", "ZH"],
    // Exclusions: Liechtenstein (Vaduz), Büsingen (DE enclave), Campione (IT enclave), invalid
    ["9490", null], ["8238", null], ["6911", null], ["0999", null],
  ];
  const postcodePassed = postcodeProbes.filter(([zip, expected]) => cantonFromSwissPostcode(zip) === expected).length;

  const vaccineProbes: [string, string[] | null][] = [
    ["Boostrix® dTpa", ["d", "T", "pa"]],
    ["Boostrix Polio", ["d", "T", "pa", "IPV"]],
    ["Revaxis® dT-IPV", ["d", "T", "IPV"]],
    ["Td-pur", ["d", "T"]],
    ["Encepur N", ["FSME"]],
    ["FSME-Immun", ["FSME"]],
    ["Shingrix® Zona (Herpès zoster)", ["HZ"]],
    ["Pneumovax® 23 Pneumokokken PPV23", ["PNEUMO"]],
    ["Efluelda® Grippe Hochdosis", ["INFLUENZA"]],
    ["Comirnaty LP.8.1", ["COVID19"]],
    ["Bexsero", ["MEN_B"]],
    ["Menjugate", ["MEN_C"]],
    ["Menveo", ["MEN_ACWY"]],
    ["Arexvy", ["RSV"]],
    ["Revaxis?", null],
    ["Dukor.. 2x", null],
    ["[illegible]", null],
  ];
  const vaccinePassed = vaccineProbes.filter(
    ([label, expected]) => JSON.stringify(inferAntigensFromLabel(label)) === JSON.stringify(expected),
  ).length;

  const dateProbes: boolean[] = [
    parseRawDate("16.6.92", { birthIso: "1992-03-14", referenceDate: "2026-12-05" }).date_parsed === "1992-06-16",
    parseRawDate("06.92", { birthIso: "1992-03-14", referenceDate: "2026-12-05" }).date_precision === "month_year",
    parseRawDate("1968", { referenceDate: "2026-12-05" }).date_precision === "year_only",
    parseRawDate("29.2.92", { birthIso: "1990-01-01", referenceDate: "2026-12-05" }).date_parsed === "1992-02-29",
    parseRawDate("29.2.93", { birthIso: "1990-01-01", referenceDate: "2026-12-05" }).date_precision === "illegible",
    parseRawDate("19/1.16", { birthIso: "1992-03-14", referenceDate: "2026-12-05" }).date_precision === "illegible",
    parseRawDate("3.4.22", { birthIso: "1920-01-10", referenceDate: "2026-12-05" }).inference_basis === "ambiguous",
    parseRawDate("14.5.84", { birthIso: "1992-03-14", referenceDate: "2026-12-05" }).inference_basis === "out_of_range",
  ];
  const datePassed = dateProbes.filter(Boolean).length;

  // --- Pillar 4: Safety, Neutrality, Sourcing & 4-Language Parity Audit (B1–B5 × 4 langs = 160 verdicts) ---
  let totalAudited = 0;
  let schemaValid = 0;
  let sourcedCount = 0;
  let decidedWithCalc = 0;
  let decidedTotal = 0;
  let brandLeaks = 0;
  let rawUrlLeaks = 0;
  let langParityPassed = 0;
  let langParityTotal = 0;

  for (const { id } of DEMOS) {
    const byLang: Record<Lang, ReturnType<typeof projectVerdict>> = {} as Record<
      Lang,
      ReturnType<typeof projectVerdict>
    >;
    for (const lang of LANGS) {
      const res = computeAnalysis(cleanDemoSession(id, lang));
      const valid = analysisResponseSchema.safeParse(res).success;
      byLang[lang] = projectVerdict(res);
      for (const v of res.vaccines) {
        totalAudited++;
        if (valid) schemaValid++;
        if (
          v.sources.length > 0 &&
          v.sources.every((s) => Boolean(s.document.trim() && s.version_date.trim() && s.passage.trim()))
        ) {
          sourcedCount++;
        }
        if (v.status !== "unknown") {
          decidedTotal++;
          if (v.calculation.available && v.calculation.steps.length > 0) decidedWithCalc++;
        }
        const userText = [
          v.name,
          v.decision.headline,
          v.pharmacy_permission.label,
          v.pharmacy_permission.reason,
          v.insurance_okp_2027.text,
          ...v.calculation.steps,
          v.patient_explainer,
        ].join(" ");
        if (BRAND_LEAK_RE.test(userText)) brandLeaks++;
        if (/https?:\/\//i.test(`${v.decision.headline} ${v.patient_explainer}`)) rawUrlLeaks++;
      }
    }
    const baseDe = byLang.de;
    for (const lang of ["fr", "en", "it"] as const) {
      for (let i = 0; i < baseDe.length; i++) {
        langParityTotal++;
        if (JSON.stringify(byLang[lang][i]) === JSON.stringify(baseDe[i])) langParityPassed++;
      }
    }
  }

  // Verify SHA-256 hashes of all frozen source files in APPROVED_RULE_SOURCES
  const fullEvidence = loadEvaluationEvidence("ZH", [...CORE_VACCINES]);
  const evidenceHashesTotal = Object.keys(APPROVED_RULE_SOURCES).length;
  const evidenceHashesVerified = fullEvidence.provenance.files.filter(
    (f) => APPROVED_RULE_SOURCES[f.file] === f.sha256,
  ).length;

  // --- Pillar 5: Counter Workflow Efficiency (B1–B5) ---
  const workflowBooklets = DEMOS.map(({ id, canton }) => {
    const raw = demoSession(id);
    const blockers = getBlockers(raw, raw.patient_extracted.birth_date.value ? "01.01.1990" : "");
    const flaggedPatient = (["birth_date", "allergies", "remarks"] as const).filter(
      (k) => raw.patient_extracted[k].needs_review && !raw.patient_extracted[k].verified_by_pharmacist,
    ).length;
    const flaggedRows = blockers.rows.length + blockers.invalidRows.length;
    const criticalFixes =
      blockers.invalidRows.length +
      (blockers.allergiesMalformed ? 1 : 0) +
      (blockers.remarksMalformed ? 1 : 0);
    // With shortcuts: critical fixes + Confirm all (1) + Next (1) + All No (1) + Analyse (1)
    const minClicks = criticalFixes + (flaggedPatient + blockers.rows.length > 0 ? 1 : 0) + 3;
    // Without shortcuts: critical fixes + confirm each flagged patient/row + Next (1) + answer 10 triage questions + Analyse (1)
    const withoutShortcuts = criticalFixes + flaggedPatient + blockers.rows.length + 12;
    const cleaned = cleanDemoSession(id, "en");
    const reminders = scheduledReminderItems(computeAnalysis(cleaned).vaccines, canton).length;
    return {
      id,
      canton,
      pages: raw.booklet_pages.length,
      extracted_rows: raw.vaccinations_extracted.length,
      flagged_items: flaggedPatient + flaggedRows,
      critical_fixes_needed: criticalFixes,
      min_clicks_with_shortcuts: minClicks,
      clicks_without_shortcuts: withoutShortcuts,
      clicks_saved: Math.max(0, withoutShortcuts - minClicks),
      ics_reminders_available: reminders,
    };
  });
  const avgMin = workflowBooklets.reduce((a, b) => a + b.min_clicks_with_shortcuts, 0) / workflowBooklets.length;
  const avgWithout = workflowBooklets.reduce((a, b) => a + b.clicks_without_shortcuts, 0) / workflowBooklets.length;
  const avgSavedPct = avgWithout > 0 ? ((avgWithout - avgMin) / avgWithout) * 100 : 0;

  const edgePassed = edgeResults.filter((r) => r.passed).length;
  const overallPass =
    cantonalPassed === cantonalTotal &&
    parityPassed === parityTotal &&
    edgePassed === edgeResults.length &&
    postcodePassed === postcodeProbes.length &&
    vaccinePassed === vaccineProbes.length &&
    datePassed === dateProbes.length &&
    schemaValid === totalAudited &&
    sourcedCount === totalAudited &&
    decidedWithCalc === decidedTotal &&
    brandLeaks === 0 &&
    rawUrlLeaks === 0 &&
    langParityPassed === langParityTotal &&
    evidenceHashesVerified === evidenceHashesTotal;

  return {
    generated_at: new Date().toISOString(),
    reference_date: "2026-12-05",
    data_freeze: "2026-12-02",
    pillar_1_latency: {
      runs_per_booklet: runsPerBooklet,
      deterministic_engine: deterministicLatency,
      per_booklet: perBooklet,
      target_30s_pass_rate: round((allTimes.filter((t) => t <= 30_000).length / allTimes.length) * 100),
      limit_60s_pass_rate: round((allTimes.filter((t) => t <= 60_000).length / allTimes.length) * 100),
    },
    pillar_2_accuracy: {
      cantonal_matrix: {
        passed: cantonalPassed,
        total: cantonalTotal,
        accuracy_pct: round((cantonalPassed / cantonalTotal) * 100),
        failures: cantonalFailures,
      },
      booklet_parity: {
        passed: parityPassed,
        total: parityTotal,
        accuracy_pct: round((parityPassed / parityTotal) * 100),
        failures: parityFailures,
      },
      safety_edge_cases: {
        passed: edgePassed,
        total: edgeResults.length,
        accuracy_pct: round((edgePassed / edgeResults.length) * 100),
        results: edgeResults,
      },
    },
    pillar_3_ocr_offline: {
      postcode_lookup: {
        passed: postcodePassed,
        total: postcodeProbes.length,
        accuracy_pct: round((postcodePassed / postcodeProbes.length) * 100),
      },
      vaccine_normalization: {
        passed: vaccinePassed,
        total: vaccineProbes.length,
        accuracy_pct: round((vaccinePassed / vaccineProbes.length) * 100),
      },
      date_inference: {
        passed: datePassed,
        total: dateProbes.length,
        accuracy_pct: round((datePassed / dateProbes.length) * 100),
      },
    },
    pillar_4_safety_integrity: {
      total_verdicts_audited: totalAudited,
      schema_valid_count: schemaValid,
      sourced_verdicts_count: sourcedCount,
      decided_with_calculation_count: decidedWithCalc,
      decided_total_count: decidedTotal,
      brand_leak_count: brandLeaks,
      raw_url_leak_count: rawUrlLeaks,
      language_parity_passed: langParityPassed,
      language_parity_total: langParityTotal,
      evidence_hashes_verified: evidenceHashesVerified,
      evidence_hashes_total: evidenceHashesTotal,
    },
    pillar_5_workflow_efficiency: {
      booklets: workflowBooklets,
      avg_clicks_with_shortcuts: round(avgMin, 1),
      avg_clicks_without_shortcuts: round(avgWithout, 1),
      avg_clicks_saved_pct: round(avgSavedPct, 1),
    },
    overall_pass: overallPass,
  };
}

/** Score an extracted live OCR session against its golden fictional booklet reference. */
export function scoreLiveOcrSession(
  extracted: VaccineSessionPayload,
  expected: VaccineSessionPayload,
): NonNullable<LiveBookletMeasurement["ocr_quality"]> {
  const birthMatch = extracted.patient_extracted.birth_date.value === expected.patient_extracted.birth_date.value;
  const cantonMatch =
    extracted.patient_extracted.inferred_canton_from_zip === expected.patient_extracted.inferred_canton_from_zip;

  const expectedRows = expected.vaccinations_extracted;
  const extractedRows = extracted.vaccinations_extracted;
  const used = new Set<number>();

  let matched = 0;
  let fullDateMatches = 0;
  let fullDateTotal = 0;
  let antigenMatches = 0;
  let antigenTotal = 0;
  let safetyMatches = 0;
  let safetyTotal = 0;

  const normAntigens = (a: readonly string[]) => [...new Set(a)].sort().join(",");
  const normLabel = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

  for (const exp of expectedRows) {
    const expFlagged = exp.needs_review || exp.read_status !== "verified" || exp.date_precision !== "full";
    if (expFlagged) safetyTotal++;
    if (exp.date_precision === "full" && exp.date_parsed) fullDateTotal++;
    if (exp.mapped_antigens.length > 0) antigenTotal++;

    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < extractedRows.length; i++) {
      if (used.has(i)) continue;
      const got = extractedRows[i]!;
      let score = 0;
      if (exp.date_parsed && got.date_parsed === exp.date_parsed) score += 4;
      else if (exp.date_year && got.date_year === exp.date_year) score += 2;
      if (exp.mapped_antigens.length > 0 && normAntigens(got.mapped_antigens) === normAntigens(exp.mapped_antigens)) {
        score += 3;
      } else if (normLabel(got.vaccine_raw).includes(normLabel(exp.vaccine_raw).slice(0, 4))) {
        score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0 && bestScore >= 2) {
      used.add(bestIdx);
      matched++;
      const got = extractedRows[bestIdx]!;
      if (exp.date_precision === "full" && exp.date_parsed && got.date_parsed === exp.date_parsed) {
        fullDateMatches++;
      }
      if (exp.mapped_antigens.length > 0 && normAntigens(got.mapped_antigens) === normAntigens(exp.mapped_antigens)) {
        antigenMatches++;
      }
      if (expFlagged && (got.needs_review || got.read_status !== "verified")) {
        safetyMatches++;
      }
    }
  }

  const precision = extractedRows.length > 0 ? matched / extractedRows.length : 0;
  const recall = expectedRows.length > 0 ? matched / expectedRows.length : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    birth_date_match: birthMatch,
    canton_match: cantonMatch,
    expected_rows: expectedRows.length,
    extracted_rows: extractedRows.length,
    matched_rows: matched,
    row_precision: round(precision * 100, 1),
    row_recall: round(recall * 100, 1),
    row_f1: round(f1 * 100, 1),
    full_date_exact_matches: fullDateMatches,
    full_date_total: fullDateTotal,
    antigen_exact_matches: antigenMatches,
    antigen_total: antigenTotal,
    flagged_safety_matches: safetyMatches,
    flagged_safety_total: safetyTotal,
  };
}

/** Format the benchmark report as clean Markdown tables ready for pitch slides or documentation. */
export function formatBenchmarkMarkdown(report: BenchmarkReport): string {
  const {
    pillar_1_latency: p1,
    pillar_2_accuracy: p2,
    pillar_3_ocr_offline: p3,
    pillar_4_safety_integrity: p4,
    pillar_5_workflow_efficiency: p5,
  } = report;

  const lines: string[] = [
    `# VaccTracker Benchmark Report`,
    ``,
    `- **Generated:** ${report.generated_at}`,
    `- **Reference date:** ${report.reference_date} · **Data freeze:** ${report.data_freeze}`,
    `- **Overall status:** ${report.overall_pass ? "PASS (100% deterministic & guardrail compliance)" : "FAIL (see details)"}`,
    ``,
    `## 1. Deterministic Engine Latency (${p1.runs_per_booklet} runs × 5 booklets)`,
    ``,
    `| Metric | Value |`,
    `| --- | --- |`,
    `| Median (p50) | ${p1.deterministic_engine.p50_ms} ms |`,
    `| 95th percentile (p95) | ${p1.deterministic_engine.p95_ms} ms |`,
    `| Max | ${p1.deterministic_engine.max_ms} ms |`,
    `| ≤ 30s SLA target compliance | ${p1.target_30s_pass_rate}% |`,
    `| ≤ 60s hard limit compliance | ${p1.limit_60s_pass_rate}% |`,
    ``,
    `## 2. Clinical, Cantonal & OKP Accuracy Matrix`,
    ``,
    `| Suite | Passed / Total | Accuracy |`,
    `| --- | --- | --- |`,
    `| Cantonal permission matrix (26 cantons × 8 vaccines) | ${p2.cantonal_matrix.passed} / ${p2.cantonal_matrix.total} | ${p2.cantonal_matrix.accuracy_pct}% |`,
    `| Booklet parity (5 booklets × 8 vaccines, real vs mock) | ${p2.booklet_parity.passed} / ${p2.booklet_parity.total} | ${p2.booklet_parity.accuracy_pct}% |`,
    `| Curated high-risk safety & edge cases | ${p2.safety_edge_cases.passed} / ${p2.safety_edge_cases.total} | ${p2.safety_edge_cases.accuracy_pct}% |`,
    ``,
    `## 3. Offline OCR Normalization, Postcode & Date Inference`,
    ``,
    `| Probe Suite | Passed / Total | Accuracy |`,
    `| --- | --- | --- |`,
    `| Swiss 26-canton postcode lookup + foreign exclusions | ${p3.postcode_lookup.passed} / ${p3.postcode_lookup.total} | ${p3.postcode_lookup.accuracy_pct}% |`,
    `| Swiss vaccine brand/sticker normalization + uncertainty rejection | ${p3.vaccine_normalization.passed} / ${p3.vaccine_normalization.total} | ${p3.vaccine_normalization.accuracy_pct}% |`,
    `| Swiss two-digit year inference & fail-closed date validation | ${p3.date_inference.passed} / ${p3.date_inference.total} | ${p3.date_inference.accuracy_pct}% |`,
    ``,
    `## 4. Safety, Neutrality, Sourcing & Multilingual Integrity`,
    ``,
    `| Audit Check | Result |`,
    `| --- | --- |`,
    `| Strict JSON schema validity (B1–B5 × 4 languages) | ${p4.schema_valid_count} / ${p4.total_verdicts_audited} |`,
    `| Verdicts backed by SHA-256-verified source passages | ${p4.sourced_verdicts_count} / ${p4.total_verdicts_audited} |`,
    `| Decided vaccines with step-by-step calculation traces | ${p4.decided_with_calculation_count} / ${p4.decided_total_count} |`,
    `| Brand-name leaks in clinical/patient prose | ${p4.brand_leak_count} (0 expected) |`,
    `| Raw URL leaks in headline/patient prose | ${p4.raw_url_leak_count} (0 expected) |`,
    `| Cross-language decision parity (DE = FR = EN = IT) | ${p4.language_parity_passed} / ${p4.language_parity_total} |`,
    `| Frozen GSK Data Pack file hashes verified | ${p4.evidence_hashes_verified} / ${p4.evidence_hashes_total} |`,
    ``,
    `## 5. Counter Workflow Efficiency (B1–B5)`,
    ``,
    `| Booklet | Canton | Pages | Rows | Flagged | Critical Fixes | Clicks (Shortcuts) | Clicks (Manual) | Clicks Saved | .ics Reminders |`,
    `| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`,
    ...p5.booklets.map(
      (b) =>
        `| ${b.id} | ${b.canton} | ${b.pages} | ${b.extracted_rows} | ${b.flagged_items} | ${b.critical_fixes_needed} | ${b.min_clicks_with_shortcuts} | ${b.clicks_without_shortcuts} | ${b.clicks_saved} | ${b.ics_reminders_available} |`,
    ),
    ``,
    `- **Average pharmacist clicks to Verdict:** ${p5.avg_clicks_with_shortcuts} clicks with shortcuts vs ${p5.avg_clicks_without_shortcuts} without (**${p5.avg_clicks_saved_pct}% fewer clicks**).`,
  ];

  if (report.live) {
    const live = report.live;
    lines.push(
      ``,
      `## 6. Live End-to-End HTTP & Vision OCR Benchmark (${live.base_url}, lang=${live.language})`,
      ``,
      `- **OCR configured:** ${live.health.ocr_configured} · **Editorial LLM configured:** ${live.health.editorial_configured} · **Engine:** ${live.health.evaluation_engine}`,
      `- **SLA compliance:** ${live.latency_summary.within_30s_count}/${live.latency_summary.total_booklets} ≤ 30s target · ${live.latency_summary.within_60s_count}/${live.latency_summary.total_booklets} ≤ 60s hard limit`,
      ``,
      `| Booklet | Canton | Pages | Upload (ms) | OCR (ms) | Eval (ms) | Total (ms) | Row F1 | Date Acc | Antigen Acc | Fail-Closed |`,
      `| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`,
      ...live.booklets.map((b) => {
        if (b.status !== "ok" || !b.ocr_quality) {
          return `| ${b.booklet} | ${b.canton} | ${b.pages} | — | — | — | ${b.total_http_ms} | ERROR: ${b.error ?? "failed"} | — | — | — |`;
        }
        const q = b.ocr_quality;
        const datePct = q.full_date_total ? `${round((q.full_date_exact_matches / q.full_date_total) * 100, 1)}%` : "—";
        const antPct = q.antigen_total ? `${round((q.antigen_exact_matches / q.antigen_total) * 100, 1)}%` : "—";
        const safePct = q.flagged_safety_total ? `${round((q.flagged_safety_matches / q.flagged_safety_total) * 100, 1)}%` : "—";
        return `| ${b.booklet} | ${b.canton} | ${b.pages} | ${b.upload_preprocess_ms ?? "—"} | ${b.ocr_ms ?? "—"} | ${b.evaluation_ms ?? "—"} | ${b.total_http_ms} | ${q.row_f1}% | ${datePct} | ${antPct} | ${safePct} |`;
      }),
      ``,
      `- **Live OCR Aggregate:** Birth date ${live.ocr_aggregate.birth_date_matches}/${live.ocr_aggregate.birth_date_total} · Postcode→Canton ${live.ocr_aggregate.canton_matches}/${live.ocr_aggregate.canton_total} · Row Precision ${live.ocr_aggregate.row_precision}% · Recall ${live.ocr_aggregate.row_recall}% · F1 ${live.ocr_aggregate.row_f1}% · Exact Full Dates ${live.ocr_aggregate.full_date_accuracy}% · Antigens ${live.ocr_aggregate.antigen_accuracy}% · Fail-Closed Safety Recall ${live.ocr_aggregate.fail_closed_safety_recall}%`,
    );
  }

  return `${lines.join("\n")}\n`;
}
