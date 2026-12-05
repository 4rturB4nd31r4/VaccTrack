import { z } from "zod";
import type { AnalysisResponse } from "@/types/analysis";

export const analysisResponseSchema = z.strictObject({
  language: z.enum(["de", "fr", "en", "it"]),
  patient_summary: z.strictObject({ age: z.number().int().nonnegative().nullable(), canton: z.string(), has_red_flags: z.boolean(), red_flag_reasons: z.array(z.string()) }),
  vaccines: z.array(z.strictObject({
    id: z.enum(["influenza", "covid19", "fsme", "herpes_zoster", "dtp", "pneumococcal", "meningococcal", "rsv"]),
    name: z.string(),
    status: z.enum(["ok", "action_needed", "unknown"]),
    decision: z.strictObject({
      code: z.enum(["due_now", "scheduled_future", "completed_no_booster", "not_indicated", "unknown_missing_data"]),
      headline: z.string(),
      next_due_date: z.union([z.iso.date(), z.null()]),
      next_due_label: z.string(),
      booklet_check_hint: z.union([z.string(), z.null()]),
    }),
    pharmacy_permission: z.strictObject({ status: z.enum(["allowed", "follow_up_only", "not_allowed", "doctor_needed"]), label: z.string(), reason: z.string() }),
    insurance_okp_2027: z.strictObject({ covered_without_rx: z.boolean(), text: z.string() }),
    calculation: z.strictObject({ available: z.boolean(), steps: z.array(z.string()) }),
    sources: z.array(z.strictObject({ document: z.string(), version_date: z.string(), passage: z.string() })),
    patient_explainer: z.string(),
  })).min(1).max(8),
}) satisfies z.ZodType<AnalysisResponse>;
