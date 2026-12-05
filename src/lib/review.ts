import type {
  HistoryStatus,
  PharmacistTriage,
  VaccinationEntry,
  VaccineSessionPayload,
} from "@/types/contract";
import { parseSwissDate } from "./dates";
import { expectedAntigensForLabel } from "./vaccineMap";

const PATIENT_FIELD_KEYS = ["birth_date", "allergies", "remarks"] as const;

/** A row still blocks evaluation when it needs review and the pharmacist neither confirmed nor ignored it. */
export function rowBlocks(v: VaccinationEntry): boolean {
  if (v.ignored) return false;
  if (!isAntigenSelectionValid(v)) return true;
  return (v.needs_review || v.read_status !== "verified" ||
    v.date_precision !== "full" || v.mapped_antigens.length === 0) && !v.verified_by_pharmacist;
}

export function isAntigenSelectionValid(v: Pick<VaccinationEntry, "vaccine_raw" | "mapped_antigens">): boolean {
  const expected = expectedAntigensForLabel(v.vaccine_raw);
  if (!expected || expected.length === 0 || v.mapped_antigens.length !== expected.length) return false;
  const selected = new Set(v.mapped_antigens);
  return expected.every((antigen) => selected.has(antigen)) && selected.size === expected.length;
}

export function isRowConfirmable(v: VaccinationEntry): boolean {
  return !v.ignored && !v.verified_by_pharmacist &&
    Boolean(v.vaccine_raw.trim() || v.date_raw.trim()) && isAntigenSelectionValid(v);
}

export function hasUnconfirmedEntries(p: VaccineSessionPayload): boolean {
  const hasFlaggedPatient = PATIENT_FIELD_KEYS.some((key) => {
    const field = p.patient_extracted[key];
    return field.needs_review && !field.verified_by_pharmacist;
  });
  return hasFlaggedPatient || p.vaccinations_extracted.some((row) =>
    !row.ignored && (!isAntigenSelectionValid(row) || isRowConfirmable(row)),
  );
}

export function canConfirmAllEntries(p: VaccineSessionPayload): boolean {
  const activeRows = p.vaccinations_extracted.filter((row) => !row.ignored);
  return activeRows.every(isAntigenSelectionValid) && hasUnconfirmedEntries(p);
}

export function confirmAllEntries(p: VaccineSessionPayload): VaccineSessionPayload {
  const verifyField = <K extends (typeof PATIENT_FIELD_KEYS)[number]>(
    field: VaccineSessionPayload["patient_extracted"][K],
  ): VaccineSessionPayload["patient_extracted"][K] => ({
    ...field,
    verified_by_pharmacist: true,
    read_status: "verified",
    needs_review: false,
  });

  return {
    ...p,
    patient_extracted: {
      ...p.patient_extracted,
      birth_date: verifyField(p.patient_extracted.birth_date),
      allergies: verifyField(p.patient_extracted.allergies),
      remarks: verifyField(p.patient_extracted.remarks),
    },
    vaccinations_extracted: p.vaccinations_extracted.map((v) =>
      isRowConfirmable(v) ? { ...v, verified_by_pharmacist: true } : v,
    ),
  };
}

export interface Blockers {
  birthDateInvalid: boolean;
  birthDateUnconfirmed: boolean;
  rows: string[];
  noCanton: boolean;
  noVaccines: boolean;
}

export function getBlockers(p: VaccineSessionPayload, birthDateInput: string): Blockers {
  const bd = p.patient_extracted.birth_date;
  return {
    birthDateInvalid: birthDateInput.trim() !== "" && parseSwissDate(birthDateInput) === null,
    birthDateUnconfirmed: bd.needs_review && !bd.verified_by_pharmacist,
    rows: p.vaccinations_extracted.filter(rowBlocks).map((v) => v.id),
    noCanton: !p.session_context.pharmacy_canton,
    noVaccines: p.session_context.requested_vaccines.length === 0,
  };
}

export function canProceedToTriage(b: Blockers): boolean {
  return !b.birthDateInvalid && !b.birthDateUnconfirmed && b.rows.length === 0;
}

export function canEvaluate(b: Blockers): boolean {
  return canProceedToTriage(b) && !b.noCanton && !b.noVaccines;
}

/** Infer whether the record is a full booklet, missing booklet info, manually entered, or unknown. */
export function inferHistoryStatus(p: VaccineSessionPayload): HistoryStatus {
  const activeRows = p.vaccinations_extracted.filter((row) => !row.ignored);
  const hasBookletOrigin =
    p.booklet_pages.length > 0 || activeRows.some((row) => row.source === "ocr");
  if (!hasBookletOrigin) {
    return activeRows.length > 0 ? "manual_entry" : "unknown_no_booklet";
  }
  const hadIgnoredRows =
    Boolean(p.has_ignored_entries) || p.vaccinations_extracted.some((row) => row.ignored);
  const bd = p.patient_extracted.birth_date;
  const hasConfirmedBirth = Boolean(bd.value) && (!bd.needs_review || bd.verified_by_pharmacist);
  const hasUnclearPage = p.extraction_warning_codes?.includes("page") ?? false;
  const hasIncompleteRow = activeRows.some(
    (row) =>
      row.date_precision !== "full" ||
      !row.date_parsed ||
      row.mapped_antigens.length === 0 ||
      row.read_status === "unverifiable" ||
      ((row.needs_review || row.read_status !== "verified") && !row.verified_by_pharmacist),
  );
  if (
    !hasConfirmedBirth ||
    activeRows.length === 0 ||
    hadIgnoredRows ||
    hasUnclearPage ||
    hasIncompleteRow
  ) {
    return "partial_booklet";
  }
  return "from_booklet";
}

/** True when document-level vaccination history is unknown or incomplete (no record, ignored rows, or unclear pages). */
export function isHistoryIncomplete(p: VaccineSessionPayload): boolean {
  const status = inferHistoryStatus(p);
  if (status === "unknown_no_booklet") return true;
  if (status !== "partial_booklet") return false;
  const activeRows = p.vaccinations_extracted.filter((row) => !row.ignored);
  const hadIgnoredRows =
    Boolean(p.has_ignored_entries) || p.vaccinations_extracted.some((row) => row.ignored);
  const bd = p.patient_extracted.birth_date;
  const hasConfirmedBirth = Boolean(bd.value) && (!bd.needs_review || bd.verified_by_pharmacist);
  const hasUnclearPage = p.extraction_warning_codes?.includes("page") ?? false;
  return !hasConfirmedBirth || activeRows.length === 0 || hadIgnoredRows || hasUnclearPage;
}

/** Safety rule: unasked clinical questions start as null (never false). Only the prescription starts as false. */
export function emptyTriage(): PharmacistTriage {
  return {
    is_pregnant: null,
    is_immunocompromised: null,
    has_autoimmune_disease: null,
    has_chronic_condition: null,
    risk_conditions: [],
    has_severe_vaccine_allergy: null,
    has_acute_severe_illness: null,
    is_post_exposure: null,
    has_medical_prescription: false,
    lives_or_visits_fsme_risk_area: null,
    close_contact_infant_under_6m: null,
    has_confirmed_covid19_infection_last_six_months: null,
  };
}

/** Keep reviewed clinical text and its uncertainty; omit images and explicitly ignored rows. */
export function toWirePayload(p: VaccineSessionPayload): VaccineSessionPayload {
  const hadIgnoredRows =
    Boolean(p.has_ignored_entries) || p.vaccinations_extracted.some((row) => row.ignored);
  return {
    ...p,
    session_context: p.session_context,
    pharmacist_triage: p.pharmacist_triage,
    patient_extracted: p.patient_extracted,
    booklet_pages: p.booklet_pages.map(({ src: _src, ...rest }) => rest),
    vaccinations_extracted: p.vaccinations_extracted
      .filter((v) => !v.ignored)
      .map(
        ({
          ignored: _ignored,
          date_inferred_from: _dateInferredFrom,
          ocr_confidence: _ocrConfidence,
          ...rest
        }) => rest,
      ),
    has_ignored_entries: hadIgnoredRows,
  };
}
