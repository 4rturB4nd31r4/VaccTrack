import type { PharmacistTriage, VaccinationEntry, VaccineSessionPayload } from "@/types/contract";
import { parseSwissDate } from "./dates";

const PATIENT_FIELD_KEYS = ["birth_date", "allergies", "remarks"] as const;

/** A row still blocks evaluation when it needs review and the pharmacist neither confirmed nor ignored it. */
export function rowBlocks(v: VaccinationEntry): boolean {
  if (v.ignored) return false;
  return (v.needs_review || v.read_status !== "verified" ||
    v.date_precision !== "full" || v.mapped_antigens.length === 0) && !v.verified_by_pharmacist;
}

export function isRowConfirmable(v: VaccinationEntry): boolean {
  return !v.ignored && !v.verified_by_pharmacist && Boolean(v.vaccine_raw.trim() || v.date_raw.trim());
}

export function hasUnconfirmedEntries(p: VaccineSessionPayload): boolean {
  const hasFlaggedPatient = PATIENT_FIELD_KEYS.some((key) => {
    const field = p.patient_extracted[key];
    return field.needs_review && !field.verified_by_pharmacist;
  });
  return hasFlaggedPatient || p.vaccinations_extracted.some(isRowConfirmable);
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
}

export function getBlockers(p: VaccineSessionPayload, birthDateInput: string): Blockers {
  const bd = p.patient_extracted.birth_date;
  return {
    birthDateInvalid: birthDateInput.trim() !== "" && parseSwissDate(birthDateInput) === null,
    birthDateUnconfirmed: bd.needs_review && !bd.verified_by_pharmacist,
    rows: p.vaccinations_extracted.filter(rowBlocks).map((v) => v.id),
    noCanton: !p.session_context.pharmacy_canton,
  };
}

export function canEvaluate(b: Blockers): boolean {
  return !b.birthDateInvalid && !b.birthDateUnconfirmed && b.rows.length === 0 && !b.noCanton;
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
    history_status: "from_booklet",
  };
}

/** Payload as sent to /evaluate: ignored rows dropped, frontend-only fields stripped. */
export function toWirePayload(p: VaccineSessionPayload): VaccineSessionPayload {
  const hadIgnoredRows = p.vaccinations_extracted.some((row) => row.ignored);
  return {
    session_context: p.session_context,
    pharmacist_triage: {
      ...p.pharmacist_triage,
      history_status: hadIgnoredRows && p.pharmacist_triage.history_status === "from_booklet"
        ? "partial_booklet"
        : p.pharmacist_triage.history_status,
    },
    patient_extracted: {
      ...p.patient_extracted,
      allergies: { ...p.patient_extracted.allergies, value: null },
      remarks: { ...p.patient_extracted.remarks, value: null },
    },
    booklet_pages: p.booklet_pages.map(({ src: _src, ...rest }) => rest),
    vaccinations_extracted: p.vaccinations_extracted
      .filter((v) => !v.ignored)
      .map(({ ignored: _ignored, review_note: _reviewNote, ...rest }) => ({ ...rest, notes: null, lot_number: null })),
  };
}
