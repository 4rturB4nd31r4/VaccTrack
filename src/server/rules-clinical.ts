import { ageOn, formatSwissDate } from "@/lib/dates";
import {
  UNCERTAIN_NOTE_PATTERN,
  hasUncertainText,
  isConfirmedExtraRow,
  isNegativePatientNote,
  isOtherVaccineSelection,
  rowHasUncertainNotes,
} from "@/lib/clinicalNotes";
import type {
  AssessmentStatus, Lang, PharmacistTriage, TraceStep, TriageBoolField,
  VaccinationEntry, VaccineKey,
} from "@/types/contract";
import { say, type Message } from "./rules-copy";

export {
  UNCERTAIN_NOTE_PATTERN,
  hasUncertainText,
  isConfirmedExtraRow,
  isNegativePatientNote,
  isOtherVaccineSelection,
  rowHasUncertainNotes,
};

const ANTIGENS: Record<VaccineKey, string[]> = {
  influenza: ["INFLUENZA"],
  covid19: ["COVID19", "COVID_19"],
  fsme: ["FSME"],
  herpes_zoster: ["HZ", "HERPES_ZOSTER"],
  dt_dtpa: ["d", "D", "T", "pa", "Pa"],
  pneumococcal: ["PNEUMO", "PNEUMOCOCCAL"],
  meningococcal: ["MEN_ACWY", "MEN_B", "MEN_C", "MENINGOCOCCAL_A", "MENINGOCOCCAL_B", "MENINGOCOCCAL_C"],
  rsv: ["RSV"],
};

export function matchesVaccine(row: VaccinationEntry, key: VaccineKey): boolean {
  return row.mapped_antigens.some((antigen) => ANTIGENS[key].includes(antigen));
}

type Dose = VaccinationEntry & { date_parsed: string };

export interface ClinicalInput {
  key: VaccineKey;
  age: number;
  birth: string;
  ref: string;
  lang: Lang;
  triage: PharmacistTriage;
  doses: Dose[];
  partialDoses?: VaccinationEntry[];
  incompleteHistory: boolean;
  clinicalRisk: boolean;
}

/** Exact calendar bounds [earliest, latest] for a partial-date (year_only or month_year) row. */
export function partialDateBounds(
  row: Pick<VaccinationEntry, "date_precision" | "date_year" | "date_month">,
): { earliest: string; latest: string } | null {
  if (row.date_precision === "year_only" && row.date_year) {
    const y = String(row.date_year).padStart(4, "0");
    return { earliest: `${y}-01-01`, latest: `${y}-12-31` };
  }
  if (row.date_precision === "month_year" && row.date_year && row.date_month) {
    const y = String(row.date_year).padStart(4, "0");
    const m = String(row.date_month).padStart(2, "0");
    const endDay = new Date(Date.UTC(row.date_year, row.date_month, 0)).getUTCDate();
    return { earliest: `${y}-${m}-01`, latest: `${y}-${m}-${String(endDay).padStart(2, "0")}` };
  }
  return null;
}

/**
 * True when a pharmacist-confirmed partial-date dose is strictly earlier than a confirmed full-date
 * dose for the same vaccine and has no uncertain clinical notes, so it cannot be the controlling latest dose.
 */
export function isSupersededPartialDose(
  row: VaccinationEntry,
  sameVaccineFullDates: readonly string[],
  birth: string | null,
  ref: string,
): boolean {
  if (!row.verified_by_pharmacist || row.read_status === "unverifiable") return false;
  if (row.date_precision !== "year_only" && row.date_precision !== "month_year") return false;
  if (rowHasUncertainNotes(row)) return false;
  const bounds = partialDateBounds(row);
  if (!bounds) return false;
  if (bounds.latest > ref) return false;
  if (birth && bounds.earliest < birth) return false;
  return sameVaccineFullDates.some((fullDate) => fullDate > bounds.latest);
}

export interface ClinicalResult {
  status: AssessmentStatus;
  reason: string;
  next: string | null;
  trace: TraceStep[];
  ask?: TriageBoolField[];
  covers?: boolean | null;
  doctor?: boolean;
  primaryCatchUp?: boolean;
  checkProduct?: boolean;
}

export function result(
  lang: Lang,
  status: AssessmentStatus,
  reason: Message,
  options: Omit<Partial<ClinicalResult>, "status" | "reason"> = {},
  params?: Record<string, string | number>,
): ClinicalResult {
  return { status, reason: say(lang, reason, params), next: null, trace: [], ...options };
}

function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1 + months, 1));
  const end = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, end));
  return next.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

function latest(dates: string[]): string {
  return dates.reduce((a, b) => (a > b ? a : b));
}

function earliest(dates: string[]): string {
  return dates.reduce((a, b) => (a < b ? a : b));
}

function doseCountLabel(lang: Lang, count: number): string {
  if (count === 0) return say(lang, "noDosesRecorded");
  if (count === 1) return say(lang, "doseSingular");
  return say(lang, "dosePlural", { n: count });
}

function dateTrace(lang: Lang, steps: [Message, string][]): TraceStep[] {
  return steps.map(([label, detail], index) => ({ step: index + 1, label: say(lang, label), detail }));
}

function scheduled(
  c: ClinicalInput,
  next: string,
  statusIfDue: "booster_due" | "catch_up_needed",
  steps: [Message, string][],
  { reason = "dueDate", covers }: { reason?: Message; covers?: boolean | null } = {},
): ClinicalResult {
  const date = formatSwissDate(next);
  return result(c.lang, next > c.ref ? "up_to_date" : statusIfDue, reason, {
    next,
    trace: dateTrace(c.lang, [...steps, ["nextDose", date]]),
    covers,
  }, { date });
}

function dt(c: ClinicalInput): ClinicalResult {
  if (!c.partialDoses?.length) return dtCore(c, c.doses);
  const withBound = (which: "earliest" | "latest"): Dose[] => {
    const combined: Dose[] = [...c.doses];
    for (const row of c.partialDoses ?? []) {
      const bounds = partialDateBounds(row);
      if (!bounds) continue;
      combined.push({ ...row, date_parsed: bounds[which] });
    }
    return [
      ...new Map(
        combined
          .sort((a, b) => a.date_parsed.localeCompare(b.date_parsed))
          .map((row) => [`${row.date_parsed}|${[...row.mapped_antigens].sort().join(",")}`, row]),
      ).values(),
    ];
  };
  const earliestResult = dtCore(c, withBound("earliest"));
  const latestResult = dtCore(c, withBound("latest"));
  const invariant =
    earliestResult.status === latestResult.status &&
    earliestResult.next === latestResult.next &&
    earliestResult.primaryCatchUp === latestResult.primaryCatchUp &&
    earliestResult.doctor === latestResult.doctor &&
    earliestResult.covers === latestResult.covers;
  if (!invariant || earliestResult.status === "unverifiable" || earliestResult.status === "information_missing") {
    return result(c.lang, "unverifiable", "formulation", { checkProduct: true });
  }
  return latestResult;
}

function dtCore(c: ClinicalInput, doses: Dose[]): ClinicalResult {
  const { lang, triage, birth, age } = c;
  if (triage.is_pregnant === true) {
    return result(lang, "information_missing", "pregnancySchedule", { doctor: true });
  }
  const uniqueDates = (test: (dose: Dose) => boolean) => [
    ...new Set(doses.filter(test).map((dose) => dose.date_parsed)),
  ];
  const d = uniqueDates((dose) => dose.mapped_antigens.includes("d") || dose.mapped_antigens.includes("D"));
  const t = uniqueDates((dose) => dose.mapped_antigens.includes("T"));
  if (c.incompleteHistory) return result(lang, "information_missing", "record");
  // Default catch-up counts in Table 4 depend on age at series start. A shorter
  // or unusually spaced history cannot certify the complete schedule.
  const expectedCount = (dates: string[]) => {
    if (!dates[0]) return 3;
    const firstAge = ageOn(birth, dates[0]);
    return firstAge < 1 ? 5 : firstAge < 7 ? 4 : 3;
  };
  const dRequired = expectedCount(d);
  const tRequired = expectedCount(t);
  if (d.length < dRequired || t.length < tRequired) {
    const count = d.length < dRequired ? d.length : t.length;
    const total = d.length < dRequired ? dRequired : tRequired;
    return result(lang, "catch_up_needed", "incomplete", {
      primaryCatchUp: true,
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["series", say(lang, "doseCount", { count, total })],
      ]),
    });
  }
  const hasPrimaryIntervals = (dates: string[]) => {
    const [first, second, third, fourth] = dates as [string, string, string, string?, ...string[]];
    const firstInterval = first >= addMonths(birth, 6) && first < addMonths(birth, 12) ? 1 : 2;
    if (second >= addMonths(first, firstInterval) && third >= addMonths(first, 8)) {
      return true;
    }
    // Historic Swiss 3+1 infant schedule (2/4/6/12m or accelerated 2/3/4/12m):
    // 3 primary infant doses spaced >= 28 days apart, then a 4th dose >= 8 months after dose 1 and >= 5 months after dose 3.
    if (fourth && first < addMonths(birth, 12)) {
      return daysBetween(first, second) >= 28 &&
        daysBetween(second, third) >= 28 &&
        fourth >= addMonths(first, 8) &&
        fourth >= addMonths(third, 5);
    }
    return false;
  };
  if (!hasPrimaryIntervals(d) || !hasPrimaryIntervals(t)) {
    return result(lang, "unverifiable", "formulation", { checkProduct: true });
  }
  const lastDt = d.at(-1)!;
  const lastT = t.at(-1)!;
  const interval = (dose: string) => {
    const doseAge = ageOn(birth, dose);
    // Impfplan 2026 §§1.4–1.5: age at administration determines the interval.
    return doseAge < 25 || doseAge >= 65 || triage.is_immunocompromised === true ? 10 : 20;
  };
  const nextDt = addMonths(lastDt, interval(lastDt) * 12);
  const nextT = addMonths(lastT, interval(lastT) * 12);
  const controllingDose = nextDt <= nextT ? lastDt : lastT;
  const baseNext = earliest([nextDt, nextT]);
  const ageAtDose = ageOn(birth, controllingDose);
  const next25 = addMonths(birth, 25 * 12);
  const lastPa = doses.filter((dose) => dose.mapped_antigens.some((antigen) => antigen === "pa" || antigen === "Pa")).at(-1)?.date_parsed;

  if (age === 25 && (!lastPa || lastPa < next25)) {
    const next = latest([next25, addMonths(lastT, 24)]);
    return scheduled(c, next, "booster_due", [
      ["lastDose", formatSwissDate(lastT)],
      ["interval", say(lang, "dt25")],
    ], { reason: "dt25" });
  }

  if (triage.close_contact_infant_under_6m !== false && age !== 25) {
    const meetsTenYears = !lastPa || addMonths(lastPa, 120) <= c.ref;
    if (meetsTenYears && triage.close_contact_infant_under_6m === null && baseNext > c.ref) {
      return result(lang, "information_missing", "infantContact", { ask: ["close_contact_infant_under_6m"] });
    }
    if (meetsTenYears && triage.close_contact_infant_under_6m === true && baseNext > c.ref) {
      const next = new Date(Date.parse(lastT) + 28 * 86_400_000).toISOString().slice(0, 10);
      return scheduled(c, next, "booster_due", [
        ["lastDose", formatSwissDate(lastT)],
        ["interval", say(lang, "pertussisContact")],
      ], { reason: "pertussisContact", covers: false });
    }
  }

  const next = age < 25 ? earliest([baseNext, latest([next25, addMonths(lastT, 24)])]) : baseNext;
  if (triage.is_immunocompromised === null && interval(controllingDose) === 20 && baseNext > c.ref) {
    return result(lang, "information_missing", "risk", { ask: ["is_immunocompromised"] });
  }
  if (next !== baseNext) {
    return scheduled(c, next, "booster_due", [
      ["lastDose", formatSwissDate(lastT)],
      ["interval", say(lang, "dt25")],
    ], { reason: "dt25" });
  }
  return scheduled(c, next, "booster_due", [
    ["lastDose", formatSwissDate(controllingDose)],
    ["ageAtDose", say(lang, "yearsOld", { n: ageAtDose })],
    ["interval", say(lang, "durationYears", { n: interval(controllingDose) })],
  ]);
}

function fsme(c: ClinicalInput): ClinicalResult {
  const { lang, doses, triage } = c;
  const exposed = triage.lives_or_visits_fsme_risk_area;
  if (exposed === null) return result(lang, "information_missing", "exposure", { ask: ["lives_or_visits_fsme_risk_area"] });
  if (!exposed) {
    return result(lang, "not_recommended", "noExposure", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: c.age })],
        ["indicationRule", say(lang, "noExposure")],
      ]),
    });
  }
  if (triage.is_immunocompromised === true) return result(lang, "information_missing", "treatment", { doctor: true });
  if (c.incompleteHistory) return result(lang, "information_missing", "record");
  const count = doses.length;
  if (count < 3) {
    const trace = dateTrace(lang, [
      ["patientAge", say(lang, "yearsOld", { n: c.age })],
      ["series", say(lang, "doseCount", { count, total: 3 })],
      ["indicationRule", say(lang, count ? "formulation" : "firstDose")],
    ]);
    // The product controls the exact primary-series dates (Impfplan 2026 §3.1a).
    return result(lang, "catch_up_needed", count ? "formulation" : "firstDose", {
      trace, covers: count ? null : undefined, checkProduct: count > 0,
    });
  }
  const [first, second, third] = doses as [Dose, Dose, Dose, ...Dose[]];
  if (daysBetween(first.date_parsed, second.date_parsed) < 14 ||
      third.date_parsed < addMonths(second.date_parsed, 5)) {
    return result(lang, "unverifiable", "formulation", { checkProduct: true });
  }
  const last = doses.at(-1)!.date_parsed;
  return scheduled(c, addMonths(last, 120), "booster_due", [
    ["series", say(lang, "doseCount", { count: 3, total: 3 })],
    ["lastDose", formatSwissDate(last)],
    ["interval", say(lang, "durationYears", { n: 10 })],
  ]);
}

const FLU_RISK = new Set(["heart", "lung", "kidney", "liver", "asplenia", "cancer"]);

function seasonal(c: ClinicalInput): ClinicalResult {
  const { triage, lang, age, key, ref, doses } = c;
  const covid = key === "covid19";
  if (covid && triage.is_pregnant === true) return result(lang, "information_missing", "pregnancySchedule", { doctor: true });
  if (covid && triage.is_immunocompromised === true) return result(lang, "information_missing", "treatment", { doctor: true });

  const fluRisk = !covid && (
    triage.is_pregnant === true || triage.is_immunocompromised === true ||
    triage.risk_conditions.some((condition) => FLU_RISK.has(condition))
  );
  if (age < 65 && !fluRisk) {
    const ask: TriageBoolField[] = [];
    if (triage.is_pregnant === null) ask.push("is_pregnant");
    if (triage.is_immunocompromised === null) ask.push("is_immunocompromised");
    if (triage.has_chronic_condition === null) ask.push("has_chronic_condition");
    if (ask.length || c.clinicalRisk) return result(lang, "information_missing", "risk", { ask });
    return result(lang, "not_recommended", "noIndication", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["indicationRule", say(lang, "noIndication")],
      ]),
    });
  }
  if (c.incompleteHistory) return result(lang, "information_missing", "record");

  const refYear = Number(ref.slice(0, 4));
  // Mid-October is the preferred start in the plan; September to mid-October can require checking which campaign supplied a documented dose.
  const year = ref < `${refYear}-09-01` ? refYear - 1 : refYear;
  const season = `${year}-10-15`;
  const last = doses.at(-1)?.date_parsed;
  if (last && last >= season) {
    return result(lang, "up_to_date", "seasonalDocumented", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["seasonWindow", formatSwissDate(season)],
        ["lastDose", formatSwissDate(last)],
        ["indicationRule", say(lang, "seasonalDocumented")],
      ]),
    });
  }
  if (last && last >= `${year}-09-01`) return result(lang, "information_missing", "seasonalUnclear");

  if (!covid) {
    const seasonalSteps: [Message, string][] = [
      ["patientAge", say(lang, "yearsOld", { n: age })],
      ["seasonWindow", formatSwissDate(season)],
      last ? ["lastDose", formatSwissDate(last)] : ["documentedDoses", say(lang, "noDosesRecorded")],
      ["nextDose", formatSwissDate(season)],
    ];
    if (ref < season) {
      return result(lang, "up_to_date", "seasonalWait", {
        next: season,
        trace: dateTrace(lang, seasonalSteps),
      }, { date: formatSwissDate(season) });
    }
    return result(lang, "booster_due", "seasonalDue", {
      next: season,
      trace: dateTrace(lang, seasonalSteps),
      covers: age < 65 && triage.is_pregnant !== true && triage.is_immunocompromised !== true ? null : undefined,
    });
  }

  const recentInfection = triage.has_confirmed_covid19_infection_last_six_months;
  if (recentInfection !== false) {
    const ask: TriageBoolField[] = recentInfection === true ? [] : ["has_confirmed_covid19_infection_last_six_months"];
    return result(lang, "information_missing", "covidInfection", { ask });
  }
  const next = last ? latest([season, addMonths(last, 6)]) : season;
  return scheduled(
    c,
    next,
    "booster_due",
    last
      ? [
          ["patientAge", say(lang, "yearsOld", { n: age })],
          ["lastDose", formatSwissDate(last)],
          ["interval", say(lang, "durationMonths", { n: 6 })],
        ]
      : [
          ["patientAge", say(lang, "yearsOld", { n: age })],
          ["seasonWindow", formatSwissDate(season)],
          ["documentedDoses", say(lang, "noDosesRecorded")],
        ],
  );
}

function zoster(c: ClinicalInput): ClinicalResult {
  const { lang, age, triage, doses } = c;
  const immune = triage.is_immunocompromised;
  if (age < 65 && immune === null) return result(lang, "information_missing", "risk", { ask: ["is_immunocompromised"] });
  if (immune === true) return result(lang, "information_missing", "treatment", { doctor: true });
  if (age < 65) {
    return result(lang, "not_recommended", "noIndication", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["indicationRule", say(lang, "noIndication")],
      ]),
    });
  }
  if (c.incompleteHistory) return result(lang, "information_missing", "record");

  const subunit = doses.filter((dose) => /\bshingrix\b/i.test(dose.vaccine_raw));
  const live = doses.filter((dose) => /\bzostavax\b/i.test(dose.vaccine_raw));
  if (subunit.length + live.length !== doses.length) return result(lang, "information_missing", "formulation", { checkProduct: true });
  const first = subunit[0];
  if (first) {
    const due = addMonths(first.date_parsed, 2);
    if (subunit.some((dose) => dose.date_parsed >= due)) {
      return result(lang, "up_to_date", "complete", {
        trace: dateTrace(lang, [
          ["patientAge", say(lang, "yearsOld", { n: age })],
          ["documentedDoses", say(lang, "doseCount", { count: Math.min(subunit.length, 2), total: 2 })],
          ["indicationRule", say(lang, "complete")],
        ]),
      });
    }
    if (subunit.length > 1) return result(lang, "unverifiable", "formulation", { checkProduct: true });
    return scheduled(c, due, "catch_up_needed", [
      ["lastDose", formatSwissDate(first.date_parsed)],
      ["interval", say(lang, "durationMonths", { n: 2 })],
    ]);
  }
  const old = live.at(-1);
  return old
    ? scheduled(c, addMonths(old.date_parsed, 2), "catch_up_needed", [
        ["lastDose", formatSwissDate(old.date_parsed)],
        ["interval", say(lang, "durationMonths", { n: 2 })],
      ])
    : result(lang, "catch_up_needed", "firstDose", {
        trace: dateTrace(lang, [
          ["patientAge", say(lang, "yearsOld", { n: age })],
          ["documentedDoses", say(lang, "noDosesRecorded")],
          ["indicationRule", say(lang, "firstDose")],
        ]),
      });
}

function pcvValence(raw: string): number | null {
  const clean = raw.replace(/[®™]/gu, "");
  if (/\b(prevenar\s*20|apexxnar)\b/i.test(clean)) return 20;
  if (/\b(prevenar\s*13|prevnar\s*13)\b/i.test(clean)) return 13;
  if (/\bvaxneuvance\b/i.test(clean)) return 15;
  if (/\bcapvaxive\b/i.test(clean)) return 21;
  const valence = /\bpcv[\s-]?(13|15|20|21)\b/i.exec(clean);
  return valence ? Number(valence[1]) : null;
}

function pneumococcal(c: ClinicalInput): ClinicalResult {
  const { lang, age, triage, doses } = c;
  if (triage.is_immunocompromised === true) return result(lang, "information_missing", "treatment", { doctor: true });
  if (age < 65) {
    const ask: TriageBoolField[] = [];
    if (triage.has_chronic_condition === null) ask.push("has_chronic_condition");
    if (triage.is_immunocompromised === null) ask.push("is_immunocompromised");
    if (ask.length || c.clinicalRisk) return result(lang, "information_missing", "risk", { ask });
    return result(lang, "not_recommended", "noIndication", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["indicationRule", say(lang, "noIndication")],
      ]),
    });
  }
  if (c.incompleteHistory) return result(lang, "information_missing", "record");
  const classified = doses.map((dose) => ({
    date: dose.date_parsed,
    valence: pcvValence(dose.vaccine_raw),
    ppv: /\b(?:pneumovax|ppv\s*23|ppsv\s*23)\b/i.test(dose.vaccine_raw),
  }));
  const completedPcv = classified.find(
    (dose) => (dose.valence === 20 || dose.valence === 21) && ageOn(c.birth, dose.date) >= 18,
  );
  if (completedPcv) {
    return result(lang, "up_to_date", "complete", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["lastDose", formatSwissDate(completedPcv.date)],
        ["indicationRule", say(lang, "complete")],
      ]),
    });
  }
  if (classified.some((dose) => dose.valence === 20 || dose.valence === 21)) {
    return result(lang, "information_missing", "treatment", { doctor: true });
  }
  if (classified.some((dose) => !dose.valence && !dose.ppv)) {
    return result(lang, "information_missing", "formulation", { checkProduct: true });
  }
  const last = classified.at(-1);
  if (!last) {
    return result(lang, "catch_up_needed", "firstDose", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["documentedDoses", say(lang, "noDosesRecorded")],
        ["indicationRule", say(lang, "firstDose")],
      ]),
    });
  }
  const next = addMonths(last.date, 12);
  // D02 §4.8 limits the additional higher-valent PCV indication for prior PCV13/15.
  const lastConjugate = classified.filter((dose) => !dose.ppv).at(-1);
  const priorCovered = !lastConjugate ||
    (lastConjugate.date >= "2023-01-01" && lastConjugate.date <= "2025-12-31");
  return scheduled(c, next, "catch_up_needed", [
    ["lastDose", formatSwissDate(last.date)],
    ["interval", say(lang, "durationMonths", { n: 12 })],
  ], { covers: priorCovered ? undefined : null });
}

function meningococcal(c: ClinicalInput): ClinicalResult {
  const { lang, age, doses, triage } = c;
  if (triage.risk_conditions.includes("asplenia") || triage.is_immunocompromised === true) {
    return result(lang, "information_missing", "treatment", { doctor: true });
  }
  if (age >= 20) {
    if (c.clinicalRisk || triage.has_chronic_condition === null || triage.is_immunocompromised === null) {
      const ask: TriageBoolField[] = [];
      if (triage.has_chronic_condition === null) ask.push("has_chronic_condition");
      if (triage.is_immunocompromised === null) ask.push("is_immunocompromised");
      return result(lang, "information_missing", "risk", { ask });
    }
    return result(lang, "not_recommended", "noIndication", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["indicationRule", say(lang, "noIndication")],
      ]),
    });
  }
  if (c.incompleteHistory) return result(lang, "information_missing", "record");
  // The childhood and adolescent schedules are separate (Impfplan §2.1).
  const adolescent = doses.filter((dose) => ageOn(c.birth, dose.date_parsed) >= 11);
  const acwy = adolescent.some((dose) =>
    dose.mapped_antigens.includes("MEN_ACWY") ||
    dose.mapped_antigens.includes("MEN_C") ||
    dose.mapped_antigens.includes("MENINGOCOCCAL_A") ||
    dose.mapped_antigens.includes("MENINGOCOCCAL_C"));
  const menB = adolescent.filter((dose) =>
    dose.mapped_antigens.includes("MEN_B") || dose.mapped_antigens.includes("MENINGOCOCCAL_B"));
  const hasBexsero = menB.some((dose) => /\bbexsero\b/i.test(dose.vaccine_raw));
  const hasTrumenba = menB.some((dose) => /\btrumenba\b/i.test(dose.vaccine_raw));
  if (menB.some((dose) => !/\b(?:bexsero|trumenba)\b/i.test(dose.vaccine_raw)) || (hasBexsero && hasTrumenba)) {
    return result(lang, "information_missing", "formulation", { checkProduct: true });
  }
  const menBIntervalMonths = hasTrumenba ? 6 : 1;
  const firstB = menB[0]?.date_parsed;
  const secondB = firstB ? addMonths(firstB, menBIntervalMonths) : null;
  const completeB = secondB && menB.some((dose) => dose.date_parsed >= secondB);
  if (acwy && completeB) {
    return result(lang, "up_to_date", "complete", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["documentedDoses", doseCountLabel(lang, adolescent.length)],
        ["indicationRule", say(lang, "complete")],
      ]),
    });
  }
  if (acwy && secondB) return scheduled(c, secondB, "catch_up_needed", [
    ["lastDose", formatSwissDate(firstB)],
    ["interval", say(lang, "durationMonths", { n: menBIntervalMonths })],
  ]);
  return result(lang, "catch_up_needed", "incomplete", {
    trace: dateTrace(lang, [
      ["patientAge", say(lang, "yearsOld", { n: age })],
      ["documentedDoses", doseCountLabel(lang, adolescent.length)],
      ["indicationRule", say(lang, "incomplete")],
    ]),
  });
}

function rsv(c: ClinicalInput): ClinicalResult {
  const { lang, age, triage, doses } = c;
  if (triage.is_pregnant === true) return result(lang, "information_missing", "pregnancySchedule", { doctor: true });
  if (age < 75) {
    const ask: TriageBoolField[] = [];
    if (triage.is_pregnant === null) ask.push("is_pregnant");
    if (triage.has_chronic_condition === null) ask.push("has_chronic_condition");
    if (triage.is_immunocompromised === null) ask.push("is_immunocompromised");
    if (ask.length || c.clinicalRisk || triage.is_immunocompromised === true) {
      return result(lang, "information_missing", "risk", { ask });
    }
    return result(lang, "not_recommended", "noIndication", {
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["indicationRule", say(lang, "noIndication")],
      ]),
    });
  }
  if (doses.length) {
    return result(lang, "up_to_date", "complete", {
      covers: false,
      trace: dateTrace(lang, [
        ["patientAge", say(lang, "yearsOld", { n: age })],
        ["lastDose", formatSwissDate(doses.at(-1)!.date_parsed)],
        ["indicationRule", say(lang, "complete")],
      ]),
    });
  }
  if (c.incompleteHistory) return result(lang, "information_missing", "record");
  return result(lang, "catch_up_needed", "firstDose", {
    covers: false,
    trace: dateTrace(lang, [
      ["patientAge", say(lang, "yearsOld", { n: age })],
      ["documentedDoses", say(lang, "noDosesRecorded")],
      ["indicationRule", say(lang, "firstDose")],
    ]),
  });
}

const assessments: Record<VaccineKey, (c: ClinicalInput) => ClinicalResult> = {
  dt_dtpa: dt, fsme, influenza: seasonal, covid19: seasonal,
  herpes_zoster: zoster, pneumococcal, meningococcal, rsv,
};

export function assessClinical(c: ClinicalInput): ClinicalResult {
  return assessments[c.key](c);
}
