import { z } from "zod";
import { CANTON_CODES } from "@/lib/cantons";
import { REFERENCE_DATE } from "@/lib/session";
import { CORE_VACCINES, type VaccineSessionPayload } from "@/types/contract";

export const languageSchema = z.enum(["de", "fr", "en", "it"]);
export const cantonSchema = z.string().refine((canton) => CANTON_CODES.includes(canton));

const text = z.string().max(500);
const nullableText = text.nullable();
const date = z.iso.date().refine((value) => !value.startsWith("0000-") && value <= REFERENCE_DATE);
const reading = z.enum(["verified", "needs_review", "unverifiable"]);
const certainty = z.number().min(0).max(1);
const tristate = z.boolean().nullable();
const review = {
  confidence: certainty,
  read_status: reading,
  needs_review: z.boolean(),
  verified_by_pharmacist: z.boolean(),
};
const region = z.object({
  page_index: z.number().int().min(0).max(99),
  x: certainty,
  y: certainty,
  width: certainty,
  height: certainty,
});
const field = z.object({
  anchor_id: z.string().min(1).max(120),
  value: nullableText,
  source_region: region.nullable(),
  ...review,
});

export const sessionSchema = z.object({
  session_context: z.object({
    reference_date: z.literal(REFERENCE_DATE),
    pharmacy_canton: cantonSchema,
    app_language: languageSchema,
    requested_vaccines: z.array(z.enum(CORE_VACCINES)).min(1).max(CORE_VACCINES.length),
  }),
  booklet_pages: z.array(z.object({
    page_index: z.number().int().min(0).max(99),
    page_id: z.string().min(1).max(120),
    filename: text,
    width_px: z.number().int().positive(),
    height_px: z.number().int().positive(),
    rotation_deg: z.number(),
  })).max(100),
  pharmacist_triage: z.object({
    is_pregnant: tristate,
    is_immunocompromised: tristate,
    has_autoimmune_disease: tristate,
    has_chronic_condition: tristate,
    risk_conditions: z.array(z.enum(["diabetes", "heart", "lung", "kidney", "liver", "asplenia", "cancer"])).max(7),
    has_severe_vaccine_allergy: tristate,
    has_acute_severe_illness: tristate,
    is_post_exposure: tristate,
    has_medical_prescription: z.boolean(),
    lives_or_visits_fsme_risk_area: tristate,
    close_contact_infant_under_6m: tristate,
    has_confirmed_covid19_infection_last_six_months: tristate.optional(),
  }),
  patient_extracted: z.object({
    birth_date: field.extend({ value: date.nullable() }),
    inferred_canton_from_zip: cantonSchema.nullable(),
    inferred_canton_region: region.nullable().optional(),
    allergies: field,
    remarks: field,
  }),
  vaccinations_extracted: z.array(z.object({
    id: z.string().min(1).max(120),
    source: z.enum(["ocr", "manual"]),
    page_section: text,
    date_raw: text,
    date_parsed: date.nullable(),
    date_year: z.number().int().min(1).max(9999).nullable(),
    date_month: z.number().int().min(1).max(12).nullable(),
    date_precision: z.enum(["full", "year_only", "month_year", "illegible"]),
    vaccine_raw: text,
    mapped_antigens: z.array(z.string().min(1).max(32)).max(32),
    lot_number: nullableText,
    has_official_stamp: z.boolean(),
    notes: nullableText,
    ...review,
    source_region: region.nullable(),
    field_regions: z.record(z.string().max(40), region).nullable(),
    ignored: z.boolean().optional(),
    date_inferred_from: text.optional(),
    ocr_confidence: certainty.optional(),
    review_note: text.optional(),
  }).refine((row) => (row.date_precision === "full") === (row.date_parsed !== null)))
    .max(300),
  has_ignored_entries: z.boolean().optional(),
  extraction_warnings: z.array(text).max(100).optional(),
  extraction_warning_codes: z.array(z.enum(["page", "noDoses", "birth"])).max(100).optional(),
}) satisfies z.ZodType<VaccineSessionPayload>;
