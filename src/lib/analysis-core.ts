import { ageOn } from "@/lib/dates";
import {
  analysisPermissionLabel,
  analysisText,
  buildPatientExplainer,
  formatNextDueLabel,
} from "@/lib/analysis-copy";
import {
  hasUncertainText,
  isConfirmedExtraRow,
  isNegativePatientNote,
  isOtherVaccineSelection,
  rowHasUncertainNotes,
} from "@/lib/clinicalNotes";
import {
  findExcipientMatches,
  formatExcipientPatientNote,
  formatExcipientReason,
} from "@/lib/excipients";
import { VACCINE_NAMES } from "@/lib/i18n";
import { hasUnresolvedRowNote, isHistoryIncomplete } from "@/lib/review";
import { compactSourceText } from "@/lib/sourceLinks";
import type { CantonRule } from "@/lib/cantons";
import {
  analysisId,
  type AnalysisPermission,
  type AnalysisResponse,
  type AnalysisVaccine,
} from "@/types/analysis";
import {
  CORE_VACCINES,
  type Citation,
  type Lang,
  type VaccineKey,
  type VaccineSessionPayload,
} from "@/types/contract";
import { evaluateSession } from "@/server/rules";
import { isSupersededPartialDose, matchesVaccine } from "@/server/rules-clinical";
import { say } from "@/server/rules-copy";

export { hasUnresolvedRowNote };

export interface AnalysisCantonMeta {
  permission: string;
  min_age: number | null;
  source: string;
  source_url: string;
}

export interface AnalysisSourceResolver {
  cantonalRules: Partial<Record<VaccineKey, AnalysisCantonMeta>>;
  workbookRules?: Partial<Record<VaccineKey, CantonRule>>;
  resolveSources: (citations: Citation[], key: VaccineKey) => AnalysisVaccine["sources"];
}

export function analysisVaccines(session: VaccineSessionPayload): VaccineKey[] {
  const selected = CORE_VACCINES.filter((key) =>
    session.session_context.requested_vaccines.includes(key),
  );
  return selected.length > 0 ? selected : [...CORE_VACCINES];
}

export function redFlags(session: VaccineSessionPayload, age: number | null, minimumAge = 16): string[] {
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

export function unknownAction(lang: Lang, reason: string, location: string): string {
  return `${analysisText(lang, "unknownLabel")} ${reason} ${analysisText(lang, "check")} ${location}.`;
}

/**
 * Shared pure deterministic response assembler used by both POST /api/v1/evaluate
 * (backed by hash-verified workbooks and PDF corpus) and client-only mock sessions
 * (backed by the matching frozen cantonal table and rule citations).
 */
export function buildAnalysisResponse(
  session: VaccineSessionPayload,
  resolver?: AnalysisSourceResolver,
): AnalysisResponse {
  const lang = session.session_context.app_language;
  const requested = analysisVaccines(session);
  const input: VaccineSessionPayload = {
    ...session,
    session_context: { ...session.session_context, requested_vaccines: requested },
  };
  const birth = session.patient_extracted.birth_date.value;
  const age = birth === null ? null : ageOn(birth, session.session_context.reference_date);
  const flags = redFlags(input, age);
  if (
    resolver &&
    age !== null &&
    requested.some((key) => {
      const minAge = resolver.cantonalRules[key]?.min_age ?? null;
      return minAge !== null && age < minAge;
    }) &&
    !flags.includes(analysisText(lang, "age"))
  ) {
    flags.push(analysisText(lang, "age"));
  }
  const summary = {
    age,
    canton: session.session_context.pharmacy_canton,
    has_red_flags: flags.length > 0,
    red_flag_reasons: flags,
  };
  if (!resolver) {
    const action = unknownAction(
      lang,
      analysisText(lang, "missing"),
      "GSK_Data_Pack/01_Official_documents, 02_Cantonal_table.xlsx, 04_Sources_metadata.xlsx",
    );
    return {
      language: lang,
      patient_summary: summary,
      vaccines: requested.map((key) => ({
        id: analysisId(key),
        name: VACCINE_NAMES[key][lang],
        status: "unknown" as const,
        decision: {
          code: "unknown_missing_data" as const,
          headline: action,
          next_due_date: null,
          next_due_label: formatNextDueLabel(lang, "unknown_missing_data", null),
          booklet_check_hint: action,
        },
        pharmacy_permission: {
          status: "doctor_needed",
          label: analysisPermissionLabel(lang, "doctor_needed"),
          reason: action,
        },
        insurance_okp_2027: {
          covered_without_rx: false,
          text: analysisText(lang, "noRxUnknown"),
        },
        calculation: { available: false, steps: [] },
        sources: [],
        patient_explainer: buildPatientExplainer({
          lang,
          code: "unknown_missing_data",
          permission: "doctor_needed",
          nextDueDate: null,
          coveredWithoutRx: false,
          compactSource: "GSK_Data_Pack",
        }),
      })),
    };
  }

  const calculated = evaluateSession(input, resolver.workbookRules);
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
    const rule = resolver.cantonalRules[key];
    const clinicalSource = assessment.citations.find((citation) => /^D0[125]$/.test(citation.source_id));
    const check =
      assessment.where_to_check ??
      `${clinicalSource?.document ?? "01_Official_documents"} · ${clinicalSource?.locator ?? ""} · ${rule?.source_url ?? "02_Cantonal_table.xlsx"}`;
    let sources: AnalysisVaccine["sources"] = [];
    let missingSource = false;
    try {
      sources = resolver.resolveSources(assessment.citations, key);
    } catch {
      missingSource = true;
    }
    const related = input.vaccinations_extracted.filter(
      (row) =>
        !row.ignored &&
        (matchesVaccine(row, key) ||
          ((row.mapped_antigens.length === 0 || isOtherVaccineSelection(row.mapped_antigens)) &&
            !isConfirmedExtraRow(row))),
    );
    const sameVaccineFullDates = related
      .filter(
        (row) =>
          matchesVaccine(row, key) &&
          row.date_precision === "full" &&
          Boolean(row.date_parsed) &&
          (birth === null || row.date_parsed! >= birth) &&
          row.date_parsed! <= input.session_context.reference_date &&
          ((!row.needs_review && row.read_status === "verified") || row.verified_by_pharmacist),
      )
      .map((row) => row.date_parsed!);
    const noteUncertain = patientNoteUncertain || related.some(rowHasUncertainNotes);
    const uncertainDose = related.some((row) => {
      if (
        key === "dt_dtpa" &&
        matchesVaccine(row, key) &&
        isSupersededPartialDose(row, sameVaccineFullDates, birth, input.session_context.reference_date)
      ) {
        return false;
      }
      return (
        !row.date_parsed ||
        row.date_precision !== "full" ||
        (birth !== null && row.date_parsed < birth) ||
        row.date_parsed > input.session_context.reference_date
      );
    });
    const excipientMatches = findExcipientMatches(
      input.patient_extracted.allergies.value,
      input.patient_extracted.remarks.value,
      key,
    );
    const excipientReason = formatExcipientReason(lang, excipientMatches);
    const excipientPatientNote = formatExcipientPatientNote(lang, excipientMatches);
    const conflictingTriage = triage.has_chronic_condition === false && triage.risk_conditions.length > 0;
    const belowAge = age !== null && age < Math.max(16, rule?.min_age ?? 16);
    const historyDependent = key === "dt_dtpa" || key === "fsme";
    const forcedDoctor =
      triage.is_pregnant === true ||
      triage.is_immunocompromised === true ||
      belowAge ||
      excipientMatches.length > 0;
    const fullBookletNoFsmeDoses = key === "fsme" && input.booklet_pages.length > 0 && related.length === 0;
    const hasCantonRule = resolver.workbookRules ? Boolean(resolver.workbookRules[key]) : Boolean(rule);
    const uncertain =
      (historyDependent && historyMissing && !fullBookletNoFsmeDoses) ||
      age === null ||
      uncertainDose ||
      noteUncertain ||
      conflictingTriage ||
      missingSource ||
      !hasCantonRule ||
      assessment.abstained ||
      ["information_missing", "unverifiable"].includes(assessment.status);
    const dueNow =
      assessment.status === "catch_up_needed" ||
      Boolean(assessment.next_due_date && assessment.next_due_date <= input.session_context.reference_date);
    const status: AnalysisVaccine["status"] = uncertain ? "unknown" : dueNow ? "action_needed" : "ok";

    let permission: AnalysisPermission;
    if (forcedDoctor) permission = "doctor_needed";
    else if (rule?.permission === "Not in cantonal list") permission = "not_allowed";
    else if (
      uncertain ||
      assessment.pharmacy_permission === "doctor_only" ||
      assessment.pharmacy_permission === "unknown_check_canton" ||
      assessment.pharmacy_permission === "allowed_with_prescription"
    ) {
      permission = "doctor_needed";
    } else {
      permission = assessment.pharmacy_permission === "allowed_follow_up_only" ? "follow_up_only" : "allowed";
    }
    const particularFlags = redFlags(session, age, Math.max(16, rule?.min_age ?? 16));
    const medicalReferralReason =
      triage.is_pregnant === true || triage.is_immunocompromised === true || belowAge
        ? [...particularFlags, analysisText(lang, "doctor")].join(" ")
        : assessment.doctor_reason;
    const reason =
      [
        excipientReason,
        medicalReferralReason,
        assessment.combo_restriction,
        assessment.cantonal_conflict_note,
      ]
        .filter(Boolean)
        .join(" ") || `${analysisPermissionLabel(lang, permission)}. ${rule?.source ?? "02_Cantonal_table.xlsx"}.`;
    const missingReason = noteUncertain
      ? analysisText(lang, "notes")
      : historyMissing
        ? analysisText(lang, "history")
        : (assessment.cantonal_conflict_note ??
          (uncertainDose ? say(lang, "unreadable") : assessment.summary_reason));
    const compactCheck = compactSourceText(check, lang);
    let action = uncertain ? unknownAction(lang, missingReason, compactCheck) : assessment.summary_reason;
    let next: string | null = uncertain ? null : assessment.next_due_date;
    if (next && next <= input.session_context.reference_date) next = "Immediate";
    if (!uncertain && !next && assessment.summary_reason === say(lang, "firstDose")) next = "Immediate";
    if (next === "Immediate") action += ` ${analysisText(lang, "immediate")}`;
    else if (!next && status !== "ok") action += ` ${analysisText(lang, "noDate")}`;
    const withoutRx =
      !uncertain &&
      !forcedDoctor &&
      permission === "allowed" &&
      assessment.pharmacy_permission === "allowed_no_prescription" &&
      assessment.okp_reimbursed === true;
    const steps = uncertain ? [] : assessment.calculation_trace.map((step) => `${step.label}: ${step.detail}`);
    const decisionCode = uncertain
      ? "unknown_missing_data"
      : next === "Immediate"
        ? "due_now"
        : next
          ? "scheduled_future"
          : assessment.status === "catch_up_needed"
            ? "due_now"
            : assessment.status === "not_recommended"
              ? "not_indicated"
              : "completed_no_booster";
    const nextDueDate = decisionCode === "scheduled_future" ? next : null;
    const nextDueLabel = formatNextDueLabel(lang, decisionCode, nextDueDate);
    return {
      id: analysisId(key),
      name: VACCINE_NAMES[key][lang],
      status,
      decision: {
        code: decisionCode,
        headline: action,
        next_due_date: nextDueDate,
        next_due_label: nextDueLabel,
        booklet_check_hint: uncertain ? check : null,
      },
      pharmacy_permission: {
        status: permission,
        label: analysisPermissionLabel(lang, permission),
        reason,
      },
      insurance_okp_2027: {
        covered_without_rx: withoutRx,
        text: `${analysisText(lang, withoutRx ? "noRx" : "noRxUnknown")} ${assessment.okp_note ?? ""}`.trim(),
      },
      calculation: { available: steps.length > 0, steps },
      sources,
      patient_explainer: buildPatientExplainer({
        lang,
        code: decisionCode,
        permission,
        nextDueDate,
        coveredWithoutRx: withoutRx,
        okpNotCovered:
          assessment.okp_reimbursed === false &&
          (permission === "allowed" || permission === "follow_up_only"),
        excipientNote: excipientPatientNote,
        compactSource: uncertain ? compactCheck : null,
      }),
    };
  });
  return { language: lang, patient_summary: summary, vaccines };
}
