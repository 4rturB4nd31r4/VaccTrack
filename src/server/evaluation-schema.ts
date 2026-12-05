import { z } from "zod";

/** The LLM has no fields for status, dates, permissions, coverage or sources. */
export const modelEvaluationSchema = z.strictObject({
  vaccines: z.array(z.strictObject({
    id: z.enum(["influenza", "covid19", "fsme", "herpes_zoster", "dtp", "pneumococcal", "meningococcal", "rsv"]),
    action_summary: z.string().min(1).max(12000),
    calculation: z.strictObject({ steps: z.array(z.string().min(1).max(4000)).max(30) }),
    patient_explainer: z.string().min(1).max(14000),
  })).min(1).max(8),
});
export type ModelEvaluation = z.infer<typeof modelEvaluationSchema>;
