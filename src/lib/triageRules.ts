import cantonalSources from "@/data/cantonal_sources_2027.json";
import type {
  PharmacistTriage,
  TriState,
  TriageBoolField,
  VaccineKey,
} from "@/types/contract";

/** Age threshold above which pregnancy screening is not applicable unless explicitly answered Yes. */
export const PREGNANCY_MAX_AGE = 55;

// Explicit cantonal exclusion profiles from the frozen GSK workbook (02_Cantonal_table.xlsx).
export const NO_PREGNANCY = new Set(["AG", "BL", "SG", "SO", "TI"]);
export const NO_IMMUNODEFICIENCY = new Set(["AR", "SG", "TI", "ZH"]);
export const NO_AUTOIMMUNE = new Set(["AR", "SG", "ZH"]);
export const WITHOUT_PARTICULAR_RISK = new Set([
  "AG",
  "BE",
  "FR",
  "GL",
  "GR",
  "LU",
  "NE",
  "SO",
  "SZ",
  "UR",
  "VS",
  "ZG",
]);

interface CantonVerificationMeta {
  verification: string;
}

const CANTON_VERIFICATIONS = cantonalSources as Record<string, CantonVerificationMeta>;

/** True when the canton's general pharmacy conditions were independently verified beyond pharmaSuisse. */
export function hasCheckedCantonalConditions(canton: string): boolean {
  const source = CANTON_VERIFICATIONS[canton];
  return Boolean(source && source.verification !== "Confirmed (pharmaSuisse only)");
}

/**
 * True when the chosen canton's rules (or unchecked general conditions) require screening for autoimmune disease.
 * Cantons with verified general conditions that do not exclude autoimmune disease (BL, BS, GE, TG, TI) return false.
 */
export function cantonChecksAutoimmune(canton: string): boolean {
  if (!canton) return true;
  return (
    NO_AUTOIMMUNE.has(canton) ||
    WITHOUT_PARTICULAR_RISK.has(canton) ||
    !hasCheckedCantonalConditions(canton)
  );
}

/** True when the chosen canton restricts pharmacy vaccination to persons without particular chronic risk (or is unchecked). */
export function cantonChecksChronicRisk(canton: string): boolean {
  if (!canton) return true;
  return WITHOUT_PARTICULAR_RISK.has(canton) || !hasCheckedCantonalConditions(canton);
}

/**
 * True when the pregnancy screening question applies to the patient.
 * Always keeps an explicit `true` answer visible so an active clinical red flag is never hidden.
 */
export function isPregnancyApplicable(
  age: number | null,
  explicitValue: TriState = null,
): boolean {
  if (explicitValue === true) return true;
  return age === null || age <= PREGNANCY_MAX_AGE;
}

export type TriageQuestionGroupId = "safety" | "vaccine" | "prescription";

export type TriStateTriageField = Exclude<TriageBoolField, "has_medical_prescription">;

/**
 * Logical counter-conversation order:
 * 1. Mandatory safety blockers
 * 2. Vaccine-specific and risk qualifiers
 * 3. Medical prescription
 */
export const ORDERED_TRIAGE_GROUPS: readonly {
  id: TriageQuestionGroupId;
  fields: readonly TriageBoolField[];
}[] = [
  {
    id: "safety",
    fields: [
      "has_severe_vaccine_allergy",
      "has_acute_severe_illness",
      "is_immunocompromised",
      "is_pregnant",
      "has_autoimmune_disease",
      "is_post_exposure",
    ],
  },
  {
    id: "vaccine",
    fields: [
      "has_chronic_condition",
      "lives_or_visits_fsme_risk_area",
      "has_confirmed_covid19_infection_last_six_months",
      "close_contact_infant_under_6m",
    ],
  },
  {
    id: "prescription",
    fields: ["has_medical_prescription"],
  },
];

export const ORDERED_TRIAGE_FIELDS: readonly TriageBoolField[] = ORDERED_TRIAGE_GROUPS.flatMap(
  (group) => [...group.fields],
);

export const TRIAGE_FIELD_ORDER: Record<TriageBoolField, number> = Object.fromEntries(
  ORDERED_TRIAGE_FIELDS.map((field, index) => [field, index]),
) as Record<TriageBoolField, number>;

export interface TriageVisibilityInput {
  age: number | null;
  canton: string;
  requestedVaccines: readonly VaccineKey[];
  triage: Pick<PharmacistTriage, "is_pregnant">;
}

export interface VisibleTriageGroup {
  id: TriageQuestionGroupId;
  fields: TriageBoolField[];
}

export interface VisibleTriageState {
  groups: VisibleTriageGroup[];
  visibleFields: TriageBoolField[];
  visibleTriStateFields: TriStateTriageField[];
  hiddenCount: number;
}

/** True when a triage field can affect the current patient, canton, or selected vaccines. */
export function isTriageFieldVisible(
  field: TriageBoolField,
  { age, canton, requestedVaccines, triage }: TriageVisibilityInput,
): boolean {
  switch (field) {
    case "is_pregnant":
      return isPregnancyApplicable(age, triage.is_pregnant);
    case "has_autoimmune_disease":
      return cantonChecksAutoimmune(canton);
    case "lives_or_visits_fsme_risk_area":
      return requestedVaccines.includes("fsme");
    case "has_confirmed_covid19_infection_last_six_months":
      return requestedVaccines.includes("covid19");
    case "close_contact_infant_under_6m":
      return requestedVaccines.includes("dt_dtpa");
    default:
      return true;
  }
}

/** Return contextually filtered and logically ordered triage groups for counter triage. */
export function getVisibleTriageGroups(input: TriageVisibilityInput): VisibleTriageState {
  const groups: VisibleTriageGroup[] = [];
  const visibleFields: TriageBoolField[] = [];
  for (const group of ORDERED_TRIAGE_GROUPS) {
    const fields = group.fields.filter((field) => isTriageFieldVisible(field, input));
    if (fields.length > 0) {
      groups.push({ id: group.id, fields });
      visibleFields.push(...fields);
    }
  }
  const visibleTriStateFields = visibleFields.filter(
    (field): field is TriStateTriageField => field !== "has_medical_prescription",
  );
  return {
    groups,
    visibleFields,
    visibleTriStateFields,
    hiddenCount: ORDERED_TRIAGE_FIELDS.length - visibleFields.length,
  };
}
