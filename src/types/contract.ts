// Shared client and server contract for the vaccination session API.
export type Lang = "de" | "fr" | "en" | "it";
export type VaccineKey =
  | "influenza"
  | "covid19"
  | "fsme"
  | "herpes_zoster"
  | "dt_dtpa"
  | "pneumococcal"
  | "meningococcal"
  | "rsv";
export const CORE_VACCINES: VaccineKey[] = [
  "influenza",
  "covid19",
  "fsme",
  "herpes_zoster",
  "dt_dtpa",
  "pneumococcal",
  "meningococcal",
  "rsv",
];

export interface Region {
  page_index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export type ReadStatus = "verified" | "needs_review" | "unverifiable";
export type DatePrecision = "full" | "month_year" | "year_only" | "illegible";
export type HistoryStatus =
  | "from_booklet"
  | "partial_booklet"
  | "manual_entry"
  | "unknown_no_booklet";
export type ExtractionWarning = "page" | "noDoses" | "birth";

export interface SessionContext {
  reference_date: string;
  pharmacy_canton: string;
  app_language: Lang;
  requested_vaccines: VaccineKey[];
}
export interface BookletPage {
  page_index: number;
  page_id: string;
  filename: string;
  width_px: number;
  height_px: number;
  rotation_deg: number;
  /** Frontend only: object URL or asset URL for display. Never sent. */
  src?: string;
}
export type TriState = boolean | null;
export interface PharmacistTriage {
  is_pregnant: TriState;
  is_immunocompromised: TriState;
  has_autoimmune_disease: TriState;
  has_chronic_condition: TriState;
  risk_conditions: string[];
  has_severe_vaccine_allergy: TriState;
  has_acute_severe_illness: TriState;
  is_post_exposure: TriState;
  has_medical_prescription: boolean;
  lives_or_visits_fsme_risk_area: TriState;
  close_contact_infant_under_6m: TriState;
  has_confirmed_covid19_infection_last_six_months?: TriState;
}
export type TriageBoolField = Exclude<keyof PharmacistTriage, "risk_conditions">;

export interface ExtractedField {
  anchor_id: string;
  value: string | null;
  confidence: number;
  read_status: ReadStatus;
  needs_review: boolean;
  verified_by_pharmacist: boolean;
  source_region: Region | null;
}
export interface PatientExtracted {
  birth_date: ExtractedField;
  inferred_canton_from_zip: string | null;
  inferred_canton_region?: Region | null;
  allergies: ExtractedField;
  remarks: ExtractedField;
}
export interface VaccinationEntry {
  id: string;
  source: "ocr" | "manual";
  page_section: string;
  date_raw: string;
  date_parsed: string | null;
  date_year: number | null;
  date_month: number | null;
  date_precision: DatePrecision;
  vaccine_raw: string;
  mapped_antigens: string[];
  lot_number: string | null;
  has_official_stamp: boolean;
  notes: string | null;
  confidence: number;
  read_status: ReadStatus;
  needs_review: boolean;
  verified_by_pharmacist: boolean;
  source_region: Region | null;
  field_regions: Record<string, Region> | null;
  review_note?: string;
  /** Frontend only: original two-digit booklet shorthand before expansion to dd.mm.yyyy / mm.yyyy. Never sent. */
  date_inferred_from?: string;
  /** Frontend only: raw OCR confidence before two-digit year inference capping. Never sent. */
  ocr_confidence?: number;
  /** Frontend only: pharmacist chose to ignore an unreadable row. Ignored rows are not sent. */
  ignored?: boolean;
}
export interface VaccineSessionPayload {
  session_context: SessionContext;
  booklet_pages: BookletPage[];
  pharmacist_triage: PharmacistTriage;
  patient_extracted: PatientExtracted;
  vaccinations_extracted: VaccinationEntry[];
  has_ignored_entries?: boolean;
  extraction_warnings?: string[];
  extraction_warning_codes?: ExtractionWarning[];
}

export type AssessmentStatus =
  | "up_to_date"
  | "booster_due"
  | "catch_up_needed"
  | "information_missing"
  | "unverifiable"
  | "not_recommended";
export type PharmacyPermission =
  | "allowed_no_prescription"
  | "allowed_follow_up_only"
  | "allowed_with_prescription"
  | "doctor_only"
  | "unknown_check_canton";
export interface Citation {
  source_id: string;
  document: string;
  version: string;
  date: string;
  passage: string;
  url: string;
  locator?: string;
}
export interface TraceStep {
  step: number;
  label: string;
  detail: string;
}
export interface VaccineAssessment {
  vaccine_key: VaccineKey;
  display_name: string;
  status: AssessmentStatus;
  pharmacy_permission: PharmacyPermission;
  cantonal_min_age: number | null;
  combo_restriction: string | null;
  cantonal_conflict_note: string | null;
  okp_reimbursed: boolean | null;
  okp_note: string | null;
  franchise_exempt: boolean;
  doctor_needed: boolean;
  doctor_reason: string | null;
  abstained: boolean;
  where_to_check: string | null;
  summary_reason: string;
  next_due_date: string | null;
  related_vaccination_ids: string[];
  calculation_trace: TraceStep[];
  citations: Citation[];
}
export interface FollowUpQuestion {
  field: TriageBoolField;
  question: string;
  reason: string;
  affects_vaccines: VaccineKey[];
}
export interface PatientExplainer {
  language: Lang;
  headline: string;
  plain_summary: string;
  action_items: string[];
  disclaimer: string;
}
export interface EvaluationResponse {
  reference_date: string;
  pharmacy_canton: string;
  computed_age_years: number | null;
  history_status: HistoryStatus;
  pending_follow_up_questions: FollowUpQuestion[];
  vaccine_assessments: VaccineAssessment[];
  patient_explainers: Record<Lang, PatientExplainer>;
}
