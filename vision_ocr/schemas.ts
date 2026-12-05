import { z } from "zod";

const nullableText = z.string().nullable();
const nullableConfidence = z.number().min(0).max(1).nullable();
export const VisionRegion = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0).max(1),
    height: z.number().min(0).max(1),
  })
  .strict();
export type VisionRegion = z.infer<typeof VisionRegion>;
const calendarDate = z.iso.date().refine((value) => !value.startsWith("0000-"), {
  error: "The calendar year must be at least 0001.",
});

export const DatePrecision = z.enum(["full", "month_year", "year_only", "illegible"]);
export type DatePrecision = z.infer<typeof DatePrecision>;

export const ExtractedDose = z
  .object({
    id: z.string(),
    page_section: nullableText.default(null),
    date_raw: nullableText.default(null),
    date_parsed: calendarDate.nullable().default(null),
    date_precision: DatePrecision.default("illegible"),
    vaccine_raw: nullableText.default(null),
    mapped_antigens: z.array(z.string()).default(() => []),
    lot_number: nullableText.default(null),
    has_official_stamp: z.boolean().nullable().default(null),
    notes: nullableText.default(null),
    confidence: nullableConfidence.default(null),
    needs_review: z.boolean().default(true),
    verified_by_pharmacist: z.boolean().default(false),
    region: VisionRegion.nullable().optional(),
    date_region: VisionRegion.nullable().optional(),
    vaccine_region: VisionRegion.nullable().optional(),
  })
  .strict()
  .refine(
    ({ date_precision, date_parsed }) => (date_precision === "full") === (date_parsed !== null),
    {
      error: "date_parsed is required for full precision and must be null otherwise.",
      path: ["date_parsed"],
    },
  );
export type ExtractedDose = z.infer<typeof ExtractedDose>;

export const PatientHeader = z
  .object({
    birth_date: calendarDate.nullable().default(null),
    birth_date_confidence: nullableConfidence.default(null),
    inferred_canton_from_zip: nullableText.default(null),
    allergies: z.array(z.string()).default(() => []),
    remarks: nullableText.default(null),
    needs_review: z.boolean().default(true),
    birth_date_region: VisionRegion.nullable().optional(),
    postal_code_region: VisionRegion.nullable().optional(),
    allergies_region: VisionRegion.nullable().optional(),
    remarks_region: VisionRegion.nullable().optional(),
  })
  .strict();
export type PatientHeader = z.infer<typeof PatientHeader>;

export const BookletExtractionResult = z
  .object({
    source_image: z.string(),
    patient: PatientHeader.nullable().default(null),
    doses: z.array(ExtractedDose).default(() => []),
    warnings: z.array(z.string()).default(() => []),
    image_needs_review: z.boolean().default(false),
  })
  .strict();
export type BookletExtractionResult = z.infer<typeof BookletExtractionResult>;

// These schemas describe the complete literal transcription sent by the vision engine.
export const VisionDose = z
  .object({
    page_section: nullableText,
    date_raw: nullableText,
    vaccine_raw: nullableText,
    lot_number: nullableText,
    has_official_stamp: z.boolean().nullable(),
    notes: nullableText,
    confidence: nullableConfidence,
    needs_review: z.boolean(),
    uncertain_fields: z.array(z.enum(["date", "vaccine", "lot_number", "stamp", "other"])),
    region: VisionRegion.nullable().default(null),
    date_region: VisionRegion.nullable().default(null),
    vaccine_region: VisionRegion.nullable().default(null),
  })
  .strict();
export type VisionDose = z.infer<typeof VisionDose>;

export const VisionPatientHeader = z
  .object({
    birth_date_raw: nullableText,
    birth_date_confidence: nullableConfidence,
    postal_code: nullableText,
    allergies: z.array(z.string()),
    remarks: nullableText,
    needs_review: z.boolean(),
    birth_date_region: VisionRegion.nullable().default(null),
    postal_code_region: VisionRegion.nullable().default(null),
    allergies_region: VisionRegion.nullable().default(null),
    remarks_region: VisionRegion.nullable().default(null),
  })
  .strict();
export type VisionPatientHeader = z.infer<typeof VisionPatientHeader>;

export const VisionTranscription = z
  .object({
    patient: VisionPatientHeader.nullable(),
    doses: z.array(VisionDose),
    image_needs_review: z.boolean(),
  })
  .strict();
export type VisionTranscription = z.infer<typeof VisionTranscription>;
