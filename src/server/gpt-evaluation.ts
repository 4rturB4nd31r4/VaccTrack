import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import {
  analysisText,
  buildCompactPatientExplainer,
  extractExcipientPatientNote,
  isExplicitlySelfPay,
} from "@/lib/analysis-copy";
import { compactSourceText } from "@/lib/sourceLinks";
import type { AnalysisResponse } from "@/types/analysis";
import { EVALUATION_INSTRUCTIONS } from "./evaluation-prompt";
import { modelEvaluationSchema, type ModelEvaluation } from "./evaluation-schema";
import { ApiError } from "./http";

export { modelEvaluationSchema } from "./evaluation-schema";

export function evaluationConfiguration(): { apiKey: string; model: string } {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const model = process.env.OPENAI_EVALUATION_MODEL?.trim();
  if (!apiKey || !model) throw new ApiError("evaluation_not_configured", 503);
  return { apiKey, model };
}

/** Equivalent reviewed wording; the LLM cannot add or drop any clinical, allergy, coverage, or source fact. */
export function editorialChoices(analysis: AnalysisResponse) {
  const lang = analysis.language;
  return analysis.vaccines.map((vaccine) => {
    const compactSource =
      vaccine.decision.code === "unknown_missing_data" && vaccine.decision.booklet_check_hint
        ? compactSourceText(vaccine.decision.booklet_check_hint, lang)
        : null;
    const excipientNote = extractExcipientPatientNote(vaccine.patient_explainer);
    const okpNotCovered = isExplicitlySelfPay(
      vaccine.insurance_okp_2027.text,
      vaccine.insurance_okp_2027.covered_without_rx,
    );
    const alternatePatient = buildCompactPatientExplainer({
      lang,
      code: vaccine.decision.code,
      permission: vaccine.pharmacy_permission.status,
      nextDueDate: vaccine.decision.next_due_date,
      coveredWithoutRx: vaccine.insurance_okp_2027.covered_without_rx,
      okpNotCovered,
      excipientNote,
      compactSource,
    });
    const patientOptions = [...new Set([vaccine.patient_explainer, alternatePatient])];
    return {
      id: vaccine.id,
      action_summary: [vaccine.decision.headline, `${analysisText(lang, "actionLead")} ${vaccine.decision.headline}`],
      calculation_steps: vaccine.calculation.steps.map((step) => [step, `${analysisText(lang, "calculationLead")} ${step}`]),
      patient_explainer: patientOptions,
    };
  });
}

export function applyEditorialCopy(analysis: AnalysisResponse, input: unknown): AnalysisResponse | null {
  const checked = modelEvaluationSchema.safeParse(input);
  if (!checked.success) return null;
  const model: ModelEvaluation = checked.data;
  const options = editorialChoices(analysis);
  if (model.vaccines.length !== analysis.vaccines.length || new Set(model.vaccines.map((v) => v.id)).size !== model.vaccines.length) return null;
  for (const entry of model.vaccines) {
    const allowed = options.find((item) => item.id === entry.id);
    if (!allowed || !allowed.action_summary.includes(entry.action_summary) ||
        !allowed.patient_explainer.includes(entry.patient_explainer) ||
        entry.calculation.steps.length !== allowed.calculation_steps.length ||
        entry.calculation.steps.some((step, index) => !allowed.calculation_steps[index]!.includes(step))) return null;
  }
  return {
    ...analysis,
    vaccines: analysis.vaccines.map((vaccine) => {
      const text = model.vaccines.find((entry) => entry.id === vaccine.id)!;
      return { ...vaccine, decision: { ...vaccine.decision, headline: text.action_summary }, patient_explainer: text.patient_explainer,
        calculation: { ...vaccine.calculation, steps: text.calculation.steps } };
    }),
  };
}

/** Optional editorial enrichment. Its failure never replaces the deterministic decision. */
export async function writeAnalysisCopy(analysis: AnalysisResponse, signal?: AbortSignal): Promise<AnalysisResponse> {
  if (signal?.aborted) throw new ApiError("request_timeout", 504);
  let config: { apiKey: string; model: string };
  try { config = evaluationConfiguration(); } catch { return analysis; }
  const client = new OpenAI({ apiKey: config.apiKey, baseURL: "https://api.openai.com/v1", timeout: 20_000, maxRetries: 0 });
  try {
    const response = await client.responses.parse({
      model: config.model,
      store: false,
      instructions: EVALUATION_INSTRUCTIONS,
      input: [{ role: "user", content: JSON.stringify({ language: analysis.language, approved_wordings: editorialChoices(analysis) }) }],
      text: { format: zodTextFormat(modelEvaluationSchema, "vaccination_wording") },
      max_output_tokens: 10000,
    }, { signal });
    if (signal?.aborted) throw new ApiError("request_timeout", 504);
    if (response.status !== "completed" || !response.output_parsed) return analysis;
    return applyEditorialCopy(analysis, response.output_parsed) ?? analysis;
  } catch {
    if (signal?.aborted) throw new ApiError("request_timeout", 504);
    return analysis;
  }
}
