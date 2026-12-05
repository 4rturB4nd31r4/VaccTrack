import { CANTONS, type CantonRule } from "@/lib/cantons";
import { ageOn, formatSwissDate, parseSwissDate } from "@/lib/dates";
import { DICTS, VACCINE_NAMES } from "@/lib/i18n";
import { inferHistoryStatus, isHistoryIncomplete } from "@/lib/review";
import type {
  EvaluationResponse, FollowUpQuestion, HistoryStatus, Lang, PharmacistTriage, PharmacyPermission,
  TriageBoolField, VaccinationEntry, VaccineAssessment, VaccineKey, VaccineSessionPayload,
} from "@/types/contract";
import {
  assessClinical,
  isConfirmedExtraRow,
  isOtherVaccineSelection,
  isSupersededPartialDose,
  matchesVaccine,
  result,
  type ClinicalResult,
} from "./rules-clinical";
import { makePatientExplainers, say, type Message } from "./rules-copy";
import {
  NO_AUTOIMMUNE,
  NO_IMMUNODEFICIENCY,
  NO_PREGNANCY,
  PREGNANCY_MAX_AGE,
  TRIAGE_FIELD_ORDER,
  cantonChecksAutoimmune,
  cantonChecksChronicRisk,
} from "@/lib/triageRules";
import {
  APPROVED_LINKS,
  getCantonalCitation, getCantonalGeneralCitation, getCantonalPrecedenceCitation,
  getFederalCitations, getVaccineCitations,
} from "./sources";

// Explicit profiles from the frozen workbook's Cantons and Rules tabs.
const CANTON_OKP_TRANSITION_UNCONFIRMED = new Set(["GE", "TI"]);
const NO_IPV_COMBINATION = new Set(["FR", "VD"]);
const PHARMACY_MIN_AGE = 16;
const CANTON_CONFLICTS: Partial<Record<string, VaccineKey[]>> = {
  NE: ["herpes_zoster", "pneumococcal", "meningococcal"],
};

interface Permission {
  permission: PharmacyPermission;
  message?: Message;
  ask?: TriageBoolField[];
  medicalOrder?: boolean;
}

function validDate(value: string | null): value is string {
  return Boolean(value && parseSwissDate(formatSwissDate(value)) === value);
}

function confirmedDose(
  row: VaccinationEntry,
  birth: string,
  ref: string,
): row is VaccinationEntry & { date_parsed: string } {
  return row.date_precision === "full" && validDate(row.date_parsed) &&
    row.date_parsed >= birth && row.date_parsed <= ref &&
    ((!row.needs_review && row.read_status === "verified") || row.verified_by_pharmacist);
}

function assessPermission(
  canton: string,
  key: VaccineKey,
  rule: CantonRule | undefined,
  age: number | null,
  triage: PharmacistTriage,
  clinical: ClinicalResult,
  doses: number,
  historyStatus: HistoryStatus,
  incompleteHistory: boolean,
): Permission {
  if (!rule) return { permission: "unknown_check_canton", message: "cantonUnknown" };
  if (rule.p === "N") return { permission: "doctor_only", message: "cantonDenied" };
  if (age === null) return { permission: "unknown_check_canton", message: "birth" };
  if (age < PHARMACY_MIN_AGE) return { permission: "doctor_only", message: "under16" };
  if (rule.minAge !== null && age < rule.minAge) return { permission: "doctor_only", message: "cantonMin" };
  if (triage.has_severe_vaccine_allergy === true) return { permission: "doctor_only", message: "allergy" };
  if (triage.has_acute_severe_illness === true) return { permission: "doctor_only", message: "illness" };
  if (triage.is_pregnant === true && NO_PREGNANCY.has(canton)) {
    return { permission: "doctor_only", message: "pregnancyDenied" };
  }
  if (triage.is_immunocompromised === true && (NO_IMMUNODEFICIENCY.has(canton) ||
      (canton === "GR" && key === "herpes_zoster"))) {
    return { permission: "doctor_only", message: "immuneDenied" };
  }
  if (triage.has_autoimmune_disease === true && NO_AUTOIMMUNE.has(canton)) {
    return { permission: "doctor_only", message: "autoimmuneDenied" };
  }
  if (rule.p === "F" && doses === 0 && !incompleteHistory) {
    return { permission: "doctor_only", message: "cantonFollow" };
  }

  let medicalOrder: Message | undefined;
  if (triage.is_pregnant === true) medicalOrder = "pregnancyRx";
  else if (triage.is_immunocompromised === true) medicalOrder = "immuneRx";
  else if (historyStatus === "unknown_no_booklet") medicalOrder = "historyRx";
  else if (triage.is_post_exposure === true) medicalOrder = "exposureRx";
  else if (clinical.primaryCatchUp) medicalOrder = "catchupRx";

  if (medicalOrder && !triage.has_medical_prescription) {
    return { permission: "doctor_only", message: medicalOrder, medicalOrder: true };
  }

  const ask: TriageBoolField[] = [];
  const needsSafetyCheck = clinical.status !== "not_recommended" && clinical.status !== "up_to_date";
  if (needsSafetyCheck) {
    const safety: TriageBoolField[] = [
      "has_severe_vaccine_allergy", "has_acute_severe_illness",
      "is_pregnant", "is_immunocompromised", "is_post_exposure",
    ];
    if (cantonChecksAutoimmune(canton)) {
      safety.push("has_autoimmune_disease");
    }
    if (cantonChecksChronicRisk(canton)) {
      safety.push("has_chronic_condition");
    }
    for (const field of safety) {
      if (triage[field] === null) ask.push(field);
    }
  }
  if (ask.length) return { permission: "unknown_check_canton", message: "safety", ask };
  if (clinical.doctor || triage.is_post_exposure === true) {
    return { permission: "doctor_only", message: triage.is_post_exposure === true ? "exposureRx" : "treatment", medicalOrder: true };
  }
  if (cantonChecksChronicRisk(canton) &&
      (triage.has_chronic_condition === true || triage.risk_conditions.length > 0 ||
       triage.has_autoimmune_disease === true || triage.is_pregnant === true || triage.is_immunocompromised === true)) {
    return { permission: "unknown_check_canton", message: "cantonUnknown" };
  }
  if (rule.p === "F" && (doses === 0 || incompleteHistory)) {
    return { permission: "unknown_check_canton", message: "cantonFollow" };
  }
  if (medicalOrder) return { permission: "allowed_with_prescription", message: medicalOrder, medicalOrder: true };
  return { permission: rule.p === "F" ? "allowed_follow_up_only" : "allowed_no_prescription" };
}

function followUpText(lang: Lang, field: TriageBoolField): string {
  if (field === "has_confirmed_covid19_infection_last_six_months") return say(lang, "covidQuestion");
  return DICTS[lang][`q_${field}`];
}

export function evaluateSession(
  payload: VaccineSessionPayload,
  workbookRules?: Partial<Record<VaccineKey, CantonRule>>,
): EvaluationResponse {
  const ctx = payload.session_context;
  const { reference_date: ref, pharmacy_canton: canton, app_language: lang } = ctx;
  const rawTriage = payload.pharmacist_triage;
  const birthField = payload.patient_extracted.birth_date;
  const birth = validDate(birthField.value) && birthField.value <= ref &&
    (!birthField.needs_review || birthField.verified_by_pharmacist) ? birthField.value : null;
  const age = birth === null ? null : ageOn(birth, ref);
  // Pregnancy screening does not apply above age 55 unless explicitly answered Yes.
  const triage: PharmacistTriage =
    age !== null && age > PREGNANCY_MAX_AGE && rawTriage.is_pregnant === null
      ? { ...rawTriage, is_pregnant: false }
      : rawTriage;
  const followUps = new Map<TriageBoolField, FollowUpQuestion>();
  const rows = payload.vaccinations_extracted.filter((row) => !row.ignored);
  const historyStatus = inferHistoryStatus(payload);
  const incompleteHistory = isHistoryIncomplete(payload);
  const clinicalRisk = triage.has_chronic_condition === true || triage.risk_conditions.length > 0;

  function evaluateVaccine(key: VaccineKey): VaccineAssessment {
    const rule = workbookRules ? workbookRules[key] : CANTONS[canton]?.rules[key];
    const matched = rows.filter((row) => matchesVaccine(row, key));
    const doses = birth === null ? [] : [...new Map(matched
      .filter((row) => confirmedDose(row, birth, ref))
      .sort((a, b) => a.date_parsed.localeCompare(b.date_parsed))
      .map((row) => [`${row.date_parsed}|${[...row.mapped_antigens].sort().join(",")}`, row]),
    ).values()];
    const fullDates = doses.map((dose) => dose.date_parsed);
    const partialDoses =
      birth !== null && key === "dt_dtpa"
        ? matched.filter((row) => isSupersededPartialDose(row, fullDates, birth, ref))
        : [];
    const supersededIds = new Set(partialDoses.map((row) => row.id));
    const unconfirmed = birth !== null && rows.some((row) =>
      (matchesVaccine(row, key) && !confirmedDose(row, birth, ref) && !supersededIds.has(row.id)) ||
      ((row.mapped_antigens.length === 0 || isOtherVaccineSelection(row.mapped_antigens)) && !isConfirmedExtraRow(row)));
    // A selected/full booklet with no recorded FSME doses is still a valid negative
    // history for the age/risk rule; DTP remains history-dependent.
    const vaccineHistoryIncomplete = incompleteHistory &&
      !(key === "fsme" && payload.booklet_pages.length > 0 && rows.length === 0);

    let clinical: ClinicalResult;
    if (birth === null || age === null) clinical = result(lang, "information_missing", "birth");
    else if (age < PHARMACY_MIN_AGE) clinical = result(lang, "information_missing", "under16");
    else if (unconfirmed) clinical = result(lang, "unverifiable", "unreadable");
    else clinical = assessClinical({ key, age, birth, ref, lang, triage, doses, partialDoses, incompleteHistory: vaccineHistoryIncomplete, clinicalRisk });

    const decision = assessPermission(canton, key, rule, age, triage, clinical, doses.length, historyStatus, incompleteHistory);
    const { permission, ask: safetyQuestions = [], message } = decision;
    for (const field of [...(clinical.ask ?? []), ...safetyQuestions]) {
      const existing = followUps.get(field);
      if (existing) {
        if (!existing.affects_vaccines.includes(key)) existing.affects_vaccines.push(key);
      } else {
        followUps.set(field, {
          field, question: followUpText(lang, field),
          reason: field === "has_confirmed_covid19_infection_last_six_months"
            ? say(lang, "covidInfection") : say(lang, "safety"),
          affects_vaccines: [key],
        });
      }
    }

    const clinicalUncertain = clinical.status === "information_missing" || clinical.status === "unverifiable";
    const legalUncertain = permission === "unknown_check_canton";
    const doctor = permission === "doctor_only";
    const due = clinical.status === "booster_due" || clinical.status === "catch_up_needed";
    const rsvNotCovered = key === "rsv" && triage.is_pregnant === false;
    const nonCoveredPurpose = triage.risk_conditions.some(
      (condition) => condition === "occupational" || condition === "travel",
    );
    const requirePreviousDoctor = permission === "allowed_follow_up_only";
    const coverageUncertain = due && !doctor && !rsvNotCovered && !nonCoveredPurpose &&
      clinical.covers !== false &&
      (clinical.covers === null || requirePreviousDoctor || CANTON_OKP_TRANSITION_UNCONFIRMED.has(canton));
    const abstained = clinicalUncertain || legalUncertain || coverageUncertain;
    let okp: boolean | null = true;
    if (doctor || rsvNotCovered || nonCoveredPurpose || clinical.covers === false || clinical.status === "not_recommended") okp = false;
    else if (abstained || !due) okp = null;

    const clinicalCitations = getVaccineCitations(key);
    const federal = getFederalCitations(Boolean(decision.medicalOrder));
    const specific = getCantonalCitation(canton, key);
    const general = getCantonalGeneralCitation(canton);
    const conflict = CANTON_CONFLICTS[canton]?.includes(key) ?? false;
    const precedence = getCantonalPrecedenceCitation();
    const citations = [
      ...clinicalCitations, ...federal,
      ...(specific ? [specific] : []), ...(general ? [general] : []),
      ...(conflict ? [precedence] : []),
    ];
    let unknown = clinicalCitations.find((citation) => citation.source_id === "D02")?.url ?? APPROVED_LINKS.reimbursement;
    if (CANTON_OKP_TRANSITION_UNCONFIRMED.has(canton)) unknown = general?.url ?? unknown;
    if (legalUncertain || requirePreviousDoctor) unknown = specific?.url ?? general?.url ?? precedence.url;
    if (clinicalUncertain) unknown = clinicalCitations[0]?.url ?? APPROVED_LINKS.vaccinationPlan;
    if (clinical.checkProduct) unknown = APPROVED_LINKS.productInformation;

    return {
      vaccine_key: key,
      display_name: VACCINE_NAMES[key][lang],
      status: clinical.status,
      pharmacy_permission: permission,
      cantonal_min_age: rule?.minAge ?? null,
      combo_restriction: key === "dt_dtpa" && NO_IPV_COMBINATION.has(canton) ? say(lang, "cantonIpv") : null,
      cantonal_conflict_note: conflict ? say(lang, "cantonConflict") : null,
      okp_reimbursed: okp,
      okp_note: say(lang, rsvNotCovered ? "rsvNoOkp" : okp ? "okp" : okp === null ? "okpUnknown" : "okpNo"),
      franchise_exempt: okp === true,
      doctor_needed: doctor,
      doctor_reason: message
        ? say(lang, message, { n: rule?.minAge ?? PHARMACY_MIN_AGE })
        : requirePreviousDoctor && due ? say(lang, "cantonFollow") : null,
      abstained,
      where_to_check: abstained ? unknown : null,
      summary_reason: clinical.reason,
      next_due_date: clinical.next,
      related_vaccination_ids: matched.map((row) => row.id),
      calculation_trace: clinical.trace,
      citations,
    };
  }

  const assessments = [...new Set(ctx.requested_vaccines)].map(evaluateVaccine);
  return {
    reference_date: ref,
    pharmacy_canton: canton,
    computed_age_years: age,
    history_status: historyStatus,
    pending_follow_up_questions: [...followUps.values()].sort(
      (a, b) => TRIAGE_FIELD_ORDER[a.field] - TRIAGE_FIELD_ORDER[b.field],
    ),
    vaccine_assessments: assessments,
    patient_explainers: makePatientExplainers(assessments),
  };
}
