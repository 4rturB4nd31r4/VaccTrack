import {
  CORE_VACCINES,
  type ExtractedField,
  type VaccinationEntry,
  type VaccineSessionPayload,
} from "@/types/contract";
import { emptyTriage } from "./review";

export const REFERENCE_DATE = "2026-12-05";
export const CANTON_ANCHOR_ID = "patient_canton";

export function createManualRow(): VaccinationEntry {
  return {
    id: `man_${crypto.randomUUID()}`,
    source: "manual",
    page_section: "—",
    date_raw: "",
    date_parsed: null,
    date_year: null,
    date_month: null,
    date_precision: "illegible",
    vaccine_raw: "",
    mapped_antigens: [],
    lot_number: null,
    has_official_stamp: false,
    notes: null,
    confidence: 1,
    read_status: "needs_review",
    needs_review: true,
    verified_by_pharmacist: false,
    source_region: null,
    field_regions: null,
  };
}

export function emptySession(canton = ""): VaccineSessionPayload {
  const field = (anchor_id: string, confidence: number): ExtractedField => ({
    anchor_id,
    value: null,
    confidence,
    read_status: "verified",
    needs_review: false,
    verified_by_pharmacist: false,
    source_region: null,
  });

  return {
    session_context: {
      reference_date: REFERENCE_DATE,
      pharmacy_canton: canton,
      app_language: "de",
      requested_vaccines: [...CORE_VACCINES],
    },
    booklet_pages: [],
    pharmacist_triage: emptyTriage(),
    patient_extracted: {
      birth_date: field("patient_birth_date", 0),
      inferred_canton_from_zip: null,
      allergies: field("patient_allergies", 1),
      remarks: field("patient_remarks", 1),
    },
    vaccinations_extracted: [],
  };
}
