import { emptySession } from "@/lib/session";
import { editorialChoices } from "@/server/gpt-evaluation";
import type { AnalysisResponse } from "@/types/analysis";
import type { VaccinationEntry, VaccineSessionPayload } from "@/types/contract";

export function dose(id: string, date: string, antigens = ["FSME"], label = "FSME"): VaccinationEntry {
  return {
    id, source: "ocr", in_core_scope: true, page_section: "A", date_raw: date.split("-").reverse().join("."),
    date_parsed: date, date_year: Number(date.slice(0, 4)), date_month: Number(date.slice(5, 7)), date_precision: "full",
    vaccine_raw: label, mapped_antigens: antigens, lot_number: null, has_official_stamp: true, notes: null,
    confidence: 0.9, read_status: "verified", needs_review: false, verified_by_pharmacist: true, source_region: null, field_regions: null,
  };
}

export function reviewedSession(): VaccineSessionPayload {
  const session = emptySession("ZH");
  Object.assign(session.session_context, { app_language: "en", patient_language: "en" });
  session.patient_extracted.birth_date.value = "1959-10-01";
  Object.assign(session.pharmacist_triage, {
    is_pregnant: false, is_immunocompromised: false, has_autoimmune_disease: false, has_chronic_condition: false,
    has_severe_vaccine_allergy: false, has_acute_severe_illness: false, is_post_exposure: false,
    lives_or_visits_fsme_risk_area: true, close_contact_infant_under_6m: false,
    has_confirmed_covid19_infection_last_six_months: false,
  });
  session.vaccinations_extracted = [
    dose("dt1", "1980-01-01", ["d", "T"], "dT"), dose("dt2", "1980-03-01", ["d", "T"], "dT"),
    dose("dt3", "1980-09-01", ["d", "T"], "dT"), dose("dt4", "2017-11-29", ["d", "T", "pa"], "dTpa"),
    dose("tbe1", "2010-02-27"), dose("tbe2", "2010-03-27"), dose("tbe3", "2010-08-27"), dose("tbe4", "2022-03-12"),
  ];
  return session;
}

export function editorialFixture(analysis: AnalysisResponse, variant = 1) {
  return copyFromChoices(editorialChoices(analysis), variant);
}

function copyFromChoices(choices: ReturnType<typeof editorialChoices>, variant: number) {
  return { vaccines: choices.map((entry) => ({ id: entry.id, action_summary: entry.action_summary[variant]!,
    calculation: { steps: entry.calculation_steps.map((step) => step[variant]!) }, patient_explainer: entry.patient_explainer[variant]! })) };
}

export function copyFromRequest(init: RequestInit, variant = 1) {
  const body = JSON.parse(String(init.body));
  const input = JSON.parse(body.input[0].content);
  return copyFromChoices(input.approved_wordings, variant);
}

export function responsesFixture(output: unknown, status = "completed") {
  return {
    id: "resp_test_evaluation", object: "response", created_at: 1798000000, status,
    error: null, incomplete_details: status === "incomplete" ? { reason: "max_output_tokens" } : null,
    output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(output), annotations: [] }] }],
  };
}
