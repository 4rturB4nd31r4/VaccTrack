import type { AnalysisResponse, AnalysisVaccine, AnalysisVaccineId } from "@/types/analysis";

// Frozen pack: D01 §5a, physical PDF p.43; D05 adult RSV guidance, PDF p.7.
// Applies to the non-live formulations evaluated by this application, not to
// arbitrary products or additional live vaccines found in an uploaded booklet.
export const COADMINISTRATION_SOURCES = [
  {
    document: "Schweizerischer Impfplan 2026",
    version: "Stand Februar 2026",
    locator: "§5a · p.43",
    url: "https://www.bag.admin.ch/dam/de/sd-web/Oj0BSN-w-Ggs/Schweizerischer%20Impfplan_2026_DE_Web_final%20(3).pdf#page=43",
  },
  {
    document: "RSV · BAG Bulletin 2026",
    version: "29.09.2026",
    locator: "p.7",
    url: "https://www.bag.admin.ch/de/bag-bulletin-2026-1-36",
  },
] as const;

const NON_LIVE_SCOPE = new Set<AnalysisVaccineId>([
  "influenza", "covid19", "fsme", "herpes_zoster", "dtp", "pneumococcal", "meningococcal",
]);

export type PairReason = "medical" | "timing_unknown" | "different_dates" | "rule_missing" | "non_live" | "rsv";
export interface VaccinePair {
  first: AnalysisVaccine;
  second: AnalysisVaccine;
  status: "same_visit" | "keep_dates" | "confirm";
  reason: PairReason;
  source: 0 | 1 | null;
}

function needsDose(vaccine: AnalysisVaccine): boolean {
  if (["unknown", "info_missing"].includes(vaccine.status) || vaccine.decision.code === "unknown_missing_data") return false;
  return vaccine.decision.code === "due_now" || vaccine.decision.code === "scheduled_future" ||
    ["action_needed", "booster_due", "catch_up_needed"].includes(vaccine.status);
}

function plannedDate(vaccine: AnalysisVaccine): string | null {
  if (vaccine.decision.code === "due_now") return "now";
  const date = vaccine.decision.next_due_date;
  return vaccine.decision.code === "scheduled_future" && date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

/** Pairwise planning guidance only: never changes a dose date or grants pharmacy permission. */
export function vaccinationPairs(analysis: AnalysisResponse): VaccinePair[] {
  const candidates = [...new Map(analysis.vaccines.filter(needsDose).map((v) => [v.id, v])).values()];
  return candidates.flatMap((first, index) => candidates.slice(index + 1).map((second): VaccinePair => {
    const pair = { first, second };
    if (analysis.patient_summary.has_red_flags || analysis.patient_summary.age === null || analysis.patient_summary.age < 18 ||
        [first, second].some((v) => v.pharmacy_permission.status !== "allowed")) {
      return { ...pair, status: "confirm", reason: "medical", source: null };
    }
    const firstDate = plannedDate(first);
    const secondDate = plannedDate(second);
    if (!firstDate || !secondDate) return { ...pair, status: "confirm", reason: "timing_unknown", source: null };
    if (firstDate !== secondDate) return { ...pair, status: "keep_dates", reason: "different_dates", source: null };
    if (first.id === "rsv" || second.id === "rsv") {
      const other = first.id === "rsv" ? second.id : first.id;
      return other === "influenza" || other === "covid19"
        ? { ...pair, status: "same_visit", reason: "rsv", source: 1 }
        : { ...pair, status: "confirm", reason: "rule_missing", source: null };
    }
    return NON_LIVE_SCOPE.has(first.id) && NON_LIVE_SCOPE.has(second.id)
      ? { ...pair, status: "same_visit", reason: "non_live", source: 0 }
      : { ...pair, status: "confirm", reason: "rule_missing", source: null };
  }));
}
