import { ageOn } from "@/lib/dates";
import { analysisPermissionLabel, analysisText } from "@/lib/analysis-copy";
import { VACCINE_NAMES } from "@/lib/i18n";
import { isHistoryIncomplete } from "@/lib/review";
import type { CantonRule } from "@/lib/cantons";
import { analysisId, type AnalysisPermission, type AnalysisResponse, type AnalysisVaccine } from "@/types/analysis";
import { CORE_VACCINES, type Citation, type Lang, type VaccineKey, type VaccineSessionPayload } from "@/types/contract";
import { loadEvaluationEvidence, type EvaluationEvidence } from "./evidence-pack";
import { evaluateSession } from "./rules";
import {
  hasUncertainText,
  isConfirmedExtraRow,
  isNegativePatientNote,
  matchesVaccine,
  rowHasUncertainNotes,
} from "./rules-clinical";
import { say } from "./rules-copy";
import { APPROVED_RULE_SOURCES } from "./rules-manifest";

export function analysisVaccines(session: VaccineSessionPayload): VaccineKey[] {
  const selected = CORE_VACCINES.filter((key) =>
    session.session_context.requested_vaccines.includes(key),
  );
  return selected.length > 0 ? selected : [...CORE_VACCINES];
}

/** Locate an original excerpt without substituting punctuation or translating the rule. */
function exactPassage(page: string, quote: string): string {
  const characters: string[] = [];
  const positions: number[] = [];
  for (let index = 0; index < page.length; index++) {
    const char = page[index]!;
    if (/\s/.test(char)) {
      if (characters.at(-1) === " ") continue;
      characters.push(" ");
    } else characters.push(char);
    positions.push(index);
  }
  const needle = quote.replace(/\s+/g, " ").trim();
  const found = characters.join("").indexOf(needle);
  // A full original page is preferable to a purported quote that cannot be located.
  return found < 0 ? page : page.slice(positions[found], positions[found + needle.length - 1]! + 1);
}

function sourcesFor(citations: Citation[], evidence: EvaluationEvidence, key: VaccineKey): AnalysisVaccine["sources"] {
  const selected = new Map<string, AnalysisVaccine["sources"][number]>();
  const add = (id: string, quote?: string) => {
    const item = evidence.items.find((source) => source.id === id);
    if (!item) throw new Error("Missing rule source");
    const fragments = quote ? quote.split(/\s*\[?…\]?\s*/).filter(Boolean) : [item.passage];
    for (const fragment of fragments) {
      const passage = quote ? exactPassage(item.passage, fragment) : fragment;
      selected.set(`${id}:${passage}`, { document: item.document, version_date: item.version, passage });
    }
  };
  for (const citation of citations) {
    if (citation.source_id === "T01") continue;
    if (citation.source_id === "D04") { add("D04:p1:precedence"); continue; }
    const page = /PDF p\. (\d+)/.exec(citation.locator ?? "")?.[1];
    if (!page) throw new Error("Missing rule locator");
    add(`${citation.source_id}:p${page}`, citation.passage);
  }
  const rule = evidence.cantonal_rules.find((entry) => entry.vaccine_key === key);
  if (!rule) throw new Error("Missing cantonal rule");
  add(rule.evidence_id);
  add(evidence.cantonal_conditions_evidence_id);
  return [...selected.values()];
}

function redFlags(session: VaccineSessionPayload, age: number | null, minimumAge = 16): string[] {
  const lang = session.session_context.app_language;
  const triage = session.pharmacist_triage;
  const flags: string[] = [];
  if (triage.is_pregnant === true) flags.push(analysisText(lang, "pregnancy"));
  if (triage.is_immunocompromised === true) flags.push(analysisText(lang, "immune"));
  if (triage.has_severe_vaccine_allergy === true) flags.push(analysisText(lang, "allergy"));
  if (triage.has_acute_severe_illness === true) flags.push(analysisText(lang, "illness"));
  if (triage.is_post_exposure === true) flags.push(analysisText(lang, "exposure"));
  if (age !== null && age < minimumAge) flags.push(analysisText(lang, "age"));
  return flags;
}

function unknownAction(lang: Lang, reason: string, location: string): string {
  return `${analysisText(lang, "unknownLabel")} ${reason} ${analysisText(lang, "check")} ${location}.`;
}

/** All medical/legal/coverage decisions and dates are completed before calling any LLM. */
export function computeAnalysis(session: VaccineSessionPayload): AnalysisResponse {
  const lang = session.session_context.app_language;
  const requested = analysisVaccines(session);
  const input: VaccineSessionPayload = {
    ...session,
    session_context: { ...session.session_context, requested_vaccines: requested },
  };
  const birth = session.patient_extracted.birth_date.value;
  const age = birth === null ? null : ageOn(birth, session.session_context.reference_date);
  let evidence: EvaluationEvidence | undefined;
  try {
    evidence = loadEvaluationEvidence(session.session_context.pharmacy_canton, requested);
    if (evidence.provenance.files.some((file) => APPROVED_RULE_SOURCES[file.file] !== file.sha256)) evidence = undefined;
  } catch { /* Missing or unreviewed rules produce info_missing, never a guessed answer. */ }

  const flags = redFlags(input, age);
  if (evidence && age !== null && evidence.cantonal_rules.some((rule) => rule.min_age !== null && age < rule.min_age) &&
      !flags.includes(analysisText(lang, "age"))) flags.push(analysisText(lang, "age"));
  const summary = { age, canton: session.session_context.pharmacy_canton, has_red_flags: flags.length > 0, red_flag_reasons: flags };
  if (!evidence) {
    const action = unknownAction(lang, analysisText(lang, "missing"), "GSK_Data_Pack/01_Official_documents, 02_Cantonal_table.xlsx, 04_Sources_metadata.xlsx");
    return { language: lang, patient_summary: summary, vaccines: requested.map((key) => ({
      id: analysisId(key), name: VACCINE_NAMES[key][lang], status: "unknown" as const,
      decision: { code: "unknown_missing_data" as const, headline: action, next_due_date: null,
        next_due_label: "To be confirmed", booklet_check_hint: action },
      pharmacy_permission: { status: "doctor_needed", label: analysisPermissionLabel(lang, "doctor_needed"), reason: action },
      insurance_okp_2027: { covered_without_rx: false, text: analysisText(lang, "noRxUnknown") },
      calculation: { available: false, steps: [] }, sources: [], patient_explainer: action,
    })) };
  }
  const workbookRules: Partial<Record<VaccineKey, CantonRule>> = {};
  for (const rule of evidence.cantonal_rules) {
    const p = ({ Allowed: "Y", "Follow-up doses only": "F", "Not in cantonal list": "N" } as Record<string, CantonRule["p"]>)[rule.permission];
    if (p) workbookRules[rule.vaccine_key] = {
      p, minAge: rule.min_age, note: rule.note, source: rule.source, url: rule.source_url, date: rule.source_date,
    };
  }
  const calculated = evaluateSession(input, workbookRules);
  const triage = input.pharmacist_triage;
  const historyMissing = isHistoryIncomplete(input);
  const patientNoteUncertain = [input.patient_extracted.allergies, input.patient_extracted.remarks].some((field) =>
    field.read_status === "unverifiable" ||
    (Boolean(field.value?.trim()) &&
      !isNegativePatientNote(field.value) &&
      (!field.verified_by_pharmacist || hasUncertainText(field.value))),
  );
  const vaccines = calculated.vaccine_assessments.map((assessment): AnalysisVaccine => {
    const key = assessment.vaccine_key;
    const rule = evidence!.cantonal_rules.find((entry) => entry.vaccine_key === key);
    const clinicalSource = assessment.citations.find((citation) => /^D0[125]$/.test(citation.source_id));
    const check = assessment.where_to_check ?? `${clinicalSource?.document ?? "01_Official_documents"} · ${clinicalSource?.locator ?? ""} · ${rule?.source_url ?? "02_Cantonal_table.xlsx"}`;
    let sources: AnalysisVaccine["sources"] = [];
    let missingSource = false;
    try { sources = sourcesFor(assessment.citations, evidence!, key); } catch { missingSource = true; }
    const related = input.vaccinations_extracted.filter(
      (row) => matchesVaccine(row, key) || (row.mapped_antigens.length === 0 && !isConfirmedExtraRow(row)),
    );
    const noteUncertain = patientNoteUncertain || related.some(rowHasUncertainNotes);
    const uncertainDose = related.some((row) => !row.date_parsed || row.date_precision !== "full" ||
      (birth !== null && row.date_parsed < birth) || row.date_parsed > input.session_context.reference_date);
    const conflictingTriage = triage.has_chronic_condition === false && triage.risk_conditions.length > 0;
    const belowAge = age !== null && age < Math.max(16, rule?.min_age ?? 16);
    const historyDependent = key === "dt_dtpa" || key === "fsme";
    const forcedDoctor = triage.is_pregnant === true || triage.is_immunocompromised === true || belowAge;
    const fullBookletNoFsmeDoses = key === "fsme" && input.booklet_pages.length > 0 && related.length === 0;
    const uncertain = (historyDependent && historyMissing && !fullBookletNoFsmeDoses) || age === null || uncertainDose || noteUncertain || conflictingTriage ||
      missingSource || !workbookRules[key] || assessment.abstained ||
      ["information_missing", "unverifiable"].includes(assessment.status);
    const dueNow = assessment.status === "catch_up_needed" ||
      Boolean(assessment.next_due_date && assessment.next_due_date <= input.session_context.reference_date);
    const status: AnalysisVaccine["status"] = uncertain ? "unknown" : dueNow ? "action_needed" : "ok";

    let permission: AnalysisPermission;
    if (forcedDoctor) permission = "doctor_needed";
    else if (rule?.permission === "Not in cantonal list") permission = "not_allowed";
    else if (uncertain || assessment.pharmacy_permission === "doctor_only" || assessment.pharmacy_permission === "unknown_check_canton" ||
             assessment.pharmacy_permission === "allowed_with_prescription") permission = "doctor_needed";
    else permission = assessment.pharmacy_permission === "allowed_follow_up_only" ? "follow_up_only" : "allowed";
    const particularFlags = redFlags(session, age, Math.max(16, rule?.min_age ?? 16));
    const reason = [
      forcedDoctor ? [...particularFlags, analysisText(lang, "doctor")].join(" ") : assessment.doctor_reason,
      assessment.combo_restriction, assessment.cantonal_conflict_note,
    ].filter(Boolean).join(" ") || `${analysisPermissionLabel(lang, permission)}. ${rule?.source ?? "02_Cantonal_table.xlsx"}.`;
    const missingReason = noteUncertain ? analysisText(lang, "notes") : historyMissing ? analysisText(lang, "history") :
      assessment.cantonal_conflict_note ?? (uncertainDose ? say(lang, "unreadable") : assessment.summary_reason);
    let action = uncertain ? unknownAction(lang, missingReason, check) : assessment.summary_reason;
    let next: string | null = uncertain ? null : assessment.next_due_date;
    if (next && next <= input.session_context.reference_date) next = "Immediate";
    if (!uncertain && !next && assessment.summary_reason === say(lang, "firstDose")) next = "Immediate";
    if (next === "Immediate") action += ` ${analysisText(lang, "immediate")}`;
    else if (!next && status !== "ok") action += ` ${analysisText(lang, "noDate")}`;
    const withoutRx = !uncertain && !forcedDoctor && permission === "allowed" &&
      assessment.pharmacy_permission === "allowed_no_prescription" && assessment.okp_reimbursed === true;
    const steps = uncertain ? [] : assessment.calculation_trace.map((step) => `${step.label}: ${step.detail}`);
    const decisionCode = uncertain ? "unknown_missing_data" : next === "Immediate" ? "due_now" :
      next ? "scheduled_future" : assessment.status === "not_recommended" ? "not_indicated" : "completed_no_booster";
    const nextDueDate = decisionCode === "scheduled_future" ? next : null;
    const nextDueLabel = decisionCode === "due_now" ? "Immediate" : decisionCode === "unknown_missing_data" ? "To be confirmed" : nextDueDate ?? "None";
    return {
      id: analysisId(key), name: VACCINE_NAMES[key][lang], status,
      decision: { code: decisionCode, headline: action, next_due_date: nextDueDate, next_due_label: nextDueLabel,
        booklet_check_hint: uncertain ? check : null },
      pharmacy_permission: { status: permission, label: analysisPermissionLabel(lang, permission), reason },
      insurance_okp_2027: { covered_without_rx: withoutRx, text: `${analysisText(lang, withoutRx ? "noRx" : "noRxUnknown")} ${assessment.okp_note ?? ""}`.trim() },
      calculation: { available: steps.length > 0, steps }, sources,
      patient_explainer: `${action} ${analysisPermissionLabel(lang, permission)}.`,
    };
  });
  return { language: lang, patient_summary: summary, vaccines };
}
