import { CORE_VACCINES, type ExtractedField, type VaccineSessionPayload } from "@/types/contract";
import { emptyTriage } from "./review";

export const REFERENCE_DATE = "2026-12-05";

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
      patient_language: "de",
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
