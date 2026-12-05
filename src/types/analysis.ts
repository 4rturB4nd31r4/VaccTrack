import type { Lang, VaccineKey } from "./contract";

export type AnalysisVaccineId = Exclude<VaccineKey, "dt_dtpa"> | "dtp";
export type AnalysisStatus = "ok" | "action_needed" | "unknown" | "up_to_date" | "booster_due" | "catch_up_needed" | "info_missing";
export type AnalysisPermission = "allowed" | "follow_up_only" | "not_allowed" | "doctor_needed";
export type DecisionCode = "due_now" | "scheduled_future" | "completed_no_booster" | "not_indicated" | "unknown_missing_data";

export interface AnalysisVaccine {
  id: AnalysisVaccineId;
  name: string;
  status: AnalysisStatus;
  decision: {
    code: DecisionCode;
    headline: string;
    next_due_date: string | null;
    next_due_label: string;
    booklet_check_hint: string | null;
  };
  /** @deprecated compatibility aliases for internal callers; not emitted by the API. */
  action_summary?: string;
  next_dose_date?: string | null;
  pharmacy_permission: { status: AnalysisPermission; label: string; reason: string };
  insurance_okp_2027: { covered_without_rx: boolean; text: string };
  calculation: { available: boolean; steps: string[] };
  sources: { document: string; version_date: string; passage: string }[];
  patient_explainer: string;
}

/** Public /api/v1/evaluate response. No model-owned decisions or extra transport fields. */
export interface AnalysisResponse {
  language: Lang;
  patient_summary: { age: number | null; canton: string; has_red_flags: boolean; red_flag_reasons: string[] };
  vaccines: AnalysisVaccine[];
}

export function analysisId(key: VaccineKey): AnalysisVaccineId {
  return key === "dt_dtpa" ? "dtp" : key;
}

export function vaccineKey(id: AnalysisVaccineId): VaccineKey {
  return id === "dtp" ? "dt_dtpa" : id;
}
