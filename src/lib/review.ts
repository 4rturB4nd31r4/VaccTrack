import type {
  HistoryStatus,
  Lang,
  PharmacistTriage,
  VaccinationEntry,
  VaccineSessionPayload,
} from "@/types/contract";
import {
  hasUncertainText,
  isConfirmedExtraRow,
  isNegativePatientNote,
  isOtherVaccineSelection,
} from "./clinicalNotes";
import { parseSwissDate } from "./dates";
import { expectedAntigensForLabel } from "./vaccineMap";

const PATIENT_FIELD_KEYS = ["birth_date", "allergies", "remarks"] as const;

/**
 * Purely administrative dose-sequence/booster annotations printed on booklets
 * (never clinical caveats, allergies, self-reports such as "lt. Pat.", or "(recopié)").
 */
const BENIGN_DOSE_NOTE =
  /^(?:\d+\.?|\d+\s*\/\s*\d+|\d+(?:re|e|st|nd|rd|th)?\.?\s*(?:dose|dosis)|auffrischung|rappel|booster|pneumokokken\s+ppv23)$/i;

export function hasUnresolvedRowNote(note: string | null | undefined): boolean {
  const trimmed = note?.trim();
  return Boolean(trimmed && !BENIGN_DOSE_NOTE.test(trimmed));
}

const VALID_LIST_ITEM = /^(?:\p{L}|[\p{L}\p{N}][\p{L}\p{N}\s'’()./-]*[\p{L}\p{N})])$/u;

/**
 * Allergies and remarks must be empty or a clean comma-separated list of items
 * (no uncertainty markers such as "?", ";", "...", newlines, or stray punctuation).
 */
export function isValidCommaList(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return true;
  if (/[\r\n?;!…[\]{}|*•]|(\.\.)/.test(value)) return false;
  const items = value.split(",");
  return items.every((raw) => {
    const item = raw.trim();
    return Boolean(item && /\p{L}/u.test(item) && VALID_LIST_ITEM.test(item));
  });
}

/** True when a manual row has not had any field filled in yet. */
export function isEmptyManualRow(v: VaccinationEntry): boolean {
  return (
    v.source === "manual" &&
    !v.ignored &&
    !v.date_raw.trim() &&
    !v.vaccine_raw.trim() &&
    !v.lot_number?.trim() &&
    !v.notes?.trim()
  );
}

/**
 * True when a manual row is still being filled in (missing date or vaccine),
 * without an actively typed illegible date. Rendered neutrally instead of as a red OCR error.
 */
export function isManualDraft(v: VaccinationEntry): boolean {
  if (v.ignored || v.source !== "manual") return false;
  const hasTypedIllegibleDate = Boolean(v.date_raw.trim()) && v.date_precision === "illegible";
  if (hasTypedIllegibleDate) return false;
  return !v.date_raw.trim() || !v.vaccine_raw.trim();
}

/** True when an active (non-ignored) row has a red/blocking error that must be fixed or ignored. */
export function isRowInvalid(v: VaccinationEntry): boolean {
  if (v.ignored) return false;
  return (
    v.date_precision === "illegible" ||
    v.read_status === "unverifiable" ||
    !v.date_raw.trim() ||
    !v.vaccine_raw.trim()
  );
}

/** True when at least one active manual row is still incomplete or invalid (gates "+ Add dose"). */
export function hasIncompleteManualRow(rows: VaccinationEntry[]): boolean {
  return rows.some((v) => v.source === "manual" && !v.ignored && isRowInvalid(v));
}

/** A row still blocks evaluation when it is invalid, has mismatched antigens, or needs review and has not been confirmed or ignored. */
export function rowBlocks(v: VaccinationEntry): boolean {
  if (v.ignored) return false;
  if (isRowInvalid(v) || !isAntigenSelectionValid(v)) return true;
  return (v.needs_review || v.read_status !== "verified" ||
    v.date_precision !== "full" || v.mapped_antigens.length === 0) && !v.verified_by_pharmacist;
}

/** True when an unrecognized, readable vaccine label can be explicitly confirmed as Other / non-evaluated. */
export function canMarkAsOtherVaccine(v: Pick<VaccinationEntry, "vaccine_raw">): boolean {
  const label = v.vaccine_raw.trim();
  return Boolean(label) && expectedAntigensForLabel(label) === null && !hasUncertainText(label);
}

export function isAntigenSelectionValid(v: Pick<VaccinationEntry, "vaccine_raw" | "mapped_antigens">): boolean {
  const expected = expectedAntigensForLabel(v.vaccine_raw);
  if (!expected || expected.length === 0) {
    return canMarkAsOtherVaccine(v) && isOtherVaccineSelection(v.mapped_antigens);
  }
  if (v.mapped_antigens.length !== expected.length) return false;
  const selected = new Set(v.mapped_antigens);
  return expected.every((antigen) => selected.has(antigen)) && selected.size === expected.length;
}

export function isRowConfirmable(v: VaccinationEntry): boolean {
  return !v.ignored && !v.verified_by_pharmacist && !isRowInvalid(v) && isAntigenSelectionValid(v);
}

export function hasBlockingValidationError(p: VaccineSessionPayload, birthDateInput?: string): boolean {
  const birthInvalid =
    (birthDateInput !== undefined
      ? birthDateInput.trim() !== "" && parseSwissDate(birthDateInput) === null
      : false) ||
    (p.patient_extracted.birth_date.read_status === "unverifiable" && !p.patient_extracted.birth_date.value);
  const allergiesMalformed = !isValidCommaList(p.patient_extracted.allergies.value);
  const remarksMalformed = !isValidCommaList(p.patient_extracted.remarks.value);
  return (
    birthInvalid ||
    allergiesMalformed ||
    remarksMalformed ||
    p.vaccinations_extracted.some((row) => !row.ignored && (isRowInvalid(row) || !isAntigenSelectionValid(row)))
  );
}

export function hasUnconfirmedEntries(p: VaccineSessionPayload, birthDateInput?: string): boolean {
  if (hasBlockingValidationError(p, birthDateInput)) return false;
  const hasFlaggedPatient = PATIENT_FIELD_KEYS.some((key) => {
    const field = p.patient_extracted[key];
    return field.needs_review && !field.verified_by_pharmacist;
  });
  return hasFlaggedPatient || p.vaccinations_extracted.some(isRowConfirmable);
}

export function canConfirmAllEntries(p: VaccineSessionPayload, birthDateInput?: string): boolean {
  return hasUnconfirmedEntries(p, birthDateInput);
}

export function confirmAllEntries(p: VaccineSessionPayload): VaccineSessionPayload {
  const verifyField = <K extends (typeof PATIENT_FIELD_KEYS)[number]>(
    key: K,
    field: VaccineSessionPayload["patient_extracted"][K],
  ): VaccineSessionPayload["patient_extracted"][K] => {
    if (key === "birth_date" && field.read_status === "unverifiable" && !field.value) {
      return field;
    }
    if ((key === "allergies" || key === "remarks") && !isValidCommaList(field.value)) {
      return field;
    }
    return {
      ...field,
      verified_by_pharmacist: true,
      read_status: "verified",
      needs_review: false,
    };
  };

  return {
    ...p,
    patient_extracted: {
      ...p.patient_extracted,
      birth_date: verifyField("birth_date", p.patient_extracted.birth_date),
      allergies: verifyField("allergies", p.patient_extracted.allergies),
      remarks: verifyField("remarks", p.patient_extracted.remarks),
    },
    vaccinations_extracted: p.vaccinations_extracted.map((v) =>
      isRowConfirmable(v) ? { ...v, verified_by_pharmacist: true } : v,
    ),
  };
}

export interface Blockers {
  birthDateInvalid: boolean;
  birthDateUnconfirmed: boolean;
  allergiesMalformed: boolean;
  remarksMalformed: boolean;
  incompleteManualRows: string[];
  invalidRows: string[];
  rows: string[];
  noCanton: boolean;
  noVaccines: boolean;
}

export function getBlockers(p: VaccineSessionPayload, birthDateInput: string): Blockers {
  const bd = p.patient_extracted.birth_date;
  const incompleteManualRows = p.vaccinations_extracted.filter(isManualDraft).map((v) => v.id);
  const draftSet = new Set(incompleteManualRows);
  const invalidRows = p.vaccinations_extracted
    .filter((v) => isRowInvalid(v) && !draftSet.has(v.id))
    .map((v) => v.id);
  const invalidSet = new Set([...incompleteManualRows, ...invalidRows]);
  return {
    birthDateInvalid: birthDateInput.trim() !== "" && parseSwissDate(birthDateInput) === null,
    birthDateUnconfirmed: bd.needs_review && !bd.verified_by_pharmacist,
    allergiesMalformed: !isValidCommaList(p.patient_extracted.allergies.value),
    remarksMalformed: !isValidCommaList(p.patient_extracted.remarks.value),
    incompleteManualRows,
    invalidRows,
    rows: p.vaccinations_extracted.filter((v) => rowBlocks(v) && !invalidSet.has(v.id)).map((v) => v.id),
    noCanton: !p.session_context.pharmacy_canton,
    noVaccines: p.session_context.requested_vaccines.length === 0,
  };
}

export function canProceedToTriage(b: Blockers): boolean {
  return (
    !b.birthDateInvalid &&
    !b.birthDateUnconfirmed &&
    !b.allergiesMalformed &&
    !b.remarksMalformed &&
    b.incompleteManualRows.length === 0 &&
    b.invalidRows.length === 0 &&
    b.rows.length === 0
  );
}

export function canEvaluate(b: Blockers): boolean {
  return canProceedToTriage(b) && !b.noCanton && !b.noVaccines;
}

/** Infer whether the record is a full booklet, missing booklet info, manually entered, or unknown. */
export function inferHistoryStatus(p: VaccineSessionPayload): HistoryStatus {
  const activeRows = p.vaccinations_extracted.filter((row) => !row.ignored);
  const hasBookletOrigin =
    p.booklet_pages.length > 0 || activeRows.some((row) => row.source === "ocr");
  if (!hasBookletOrigin) {
    return activeRows.length > 0 ? "manual_entry" : "unknown_no_booklet";
  }
  const hadIgnoredRows =
    Boolean(p.has_ignored_entries) || p.vaccinations_extracted.some((row) => row.ignored);
  const bd = p.patient_extracted.birth_date;
  const hasConfirmedBirth = Boolean(bd.value) && (!bd.needs_review || bd.verified_by_pharmacist);
  const hasUnclearPage = p.extraction_warning_codes?.includes("page") ?? false;
  const hasIncompleteRow = activeRows.some(
    (row) =>
      row.date_precision !== "full" ||
      !row.date_parsed ||
      (row.mapped_antigens.length === 0 && !isConfirmedExtraRow(row)) ||
      row.read_status === "unverifiable" ||
      ((row.needs_review || row.read_status !== "verified") && !row.verified_by_pharmacist),
  );
  if (
    !hasConfirmedBirth ||
    activeRows.length === 0 ||
    hadIgnoredRows ||
    hasUnclearPage ||
    hasIncompleteRow
  ) {
    return "partial_booklet";
  }
  return "from_booklet";
}

export type HistoryGapCode =
  | "missing_birth_date"
  | "no_doses"
  | "ignored_rows"
  | "partial_dates"
  | "unmapped_vaccines"
  | "unverified_notes"
  | "unclear_page"
  | "patient_notes";

export interface HistoryGap {
  code: HistoryGapCode;
  items: string[];
  count: number;
}

const LOCALE_INDEX: Record<Lang, 0 | 1 | 2 | 3> = { de: 0, fr: 1, en: 2, it: 3 };
const pickLang = (lang: Lang, tuple: readonly [string, string, string, string]): string =>
  tuple[LOCALE_INDEX[lang]];

/** Strip matching outer parentheses so formatted "(note)" never produces "((note))". */
function unwrapOuterParens(text: string): string {
  let out = text.trim();
  while (out.startsWith("(") && out.endsWith(")") && out.length > 2) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

/** Localize standard handwritten Swiss booklet caveat notes while leaving custom clinical text intact. */
export function localizeBookletNote(note: string, lang: Lang): string {
  const clean = unwrapOuterParens(note);
  if (/^(?:recopi[ée]e?|abgeschrieben|übertragen|copied(?:\s+entry)?|ricopiat[oa])$/iu.test(clean)) {
    return pickLang(lang, ["übertragen", "recopié", "copied entry", "ricopiato"]);
  }
  if (
    /^(?:lt\.?\s*pat(?:ient(?:in)?)?\.?|laut\s+pat(?:ient(?:in)?)?|gem[aä]ss\s+pat(?:ient(?:in)?)?|(?:selon|d[’']apr[èe]s)\s+(?:(?:le|la)\s+)?patiente?|rapport[ée]e?\s+par\s+(?:(?:le|la)\s+)?patiente?|patient[- ]reported|self[- ]reported|riferito\s+dalla\s+persona)$/iu.test(
      clean,
    )
  ) {
    return pickLang(lang, ["lt. Patient/in", "selon la personne", "self-reported", "riferito dalla persona"]);
  }
  return clean;
}

/** Localize generic handwritten vaccine descriptors (never translating proprietary brand names). */
export function localizeBookletVaccineLabel(vaccineRaw: string, lang: Lang): string {
  const trimmed = vaccineRaw.trim();
  if (/^(?:rappel\s+t[ée]tanos|tetanus[- ]?auffrischung|tetanus\s+booster|richiamo\s+tetano)$/iu.test(trimmed)) {
    return pickLang(lang, ["Tetanus-Auffrischung", "rappel Tétanos", "Tetanus booster", "richiamo Tetano"]);
  }
  if (/^(?:tetanus|t[ée]tanos|tetano)$/iu.test(trimmed)) {
    return pickLang(lang, ["Tetanus", "Tétanos", "Tetanus", "Tetano"]);
  }
  if (/^(?:diphtherie|dipht[ée]rie|diphtheria|difterite)$/iu.test(trimmed)) {
    return pickLang(lang, ["Diphtherie", "Diphtérie", "Diphtheria", "Difterite"]);
  }
  if (/\((?:reise|voyage|travel|viaggio)\)$/iu.test(trimmed)) {
    return trimmed.replace(
      /\((?:reise|voyage|travel|viaggio)\)$/iu,
      `(${pickLang(lang, ["Reise", "voyage", "travel", "viaggio"])})`,
    );
  }
  return trimmed;
}

function rowLabel(row: VaccinationEntry, lang?: Lang): string {
  const vaccineText = lang ? localizeBookletVaccineLabel(row.vaccine_raw, lang) : row.vaccine_raw.trim();
  return [row.date_raw.trim(), vaccineText].filter(Boolean).join(" · ") || row.page_section;
}

/** Return concrete, actionable booklet gaps and notes explaining why booklet information is incomplete or needs clarification. */
export function getHistoryStatusDetails(p: VaccineSessionPayload, lang?: Lang): HistoryGap[] {
  const gaps: HistoryGap[] = [];
  const activeRows = p.vaccinations_extracted.filter((row) => !row.ignored);
  const ignoredRows = p.vaccinations_extracted.filter((row) => row.ignored);
  const hasBookletOrigin =
    p.booklet_pages.length > 0 || activeRows.some((row) => row.source === "ocr");
  const bd = p.patient_extracted.birth_date;
  const hasConfirmedBirth = Boolean(bd.value) && (!bd.needs_review || bd.verified_by_pharmacist);

  if (hasBookletOrigin && !hasConfirmedBirth) {
    gaps.push({ code: "missing_birth_date", items: [], count: 1 });
  }
  if (hasBookletOrigin && activeRows.length === 0) {
    gaps.push({ code: "no_doses", items: [], count: 1 });
  }
  if (ignoredRows.length > 0 || p.has_ignored_entries) {
    gaps.push({
      code: "ignored_rows",
      items: ignoredRows.map((row) => rowLabel(row, lang)),
      count: ignoredRows.length || 1,
    });
  }
  const partialRows = activeRows.filter(
    (row) => row.date_precision !== "full" || !row.date_parsed,
  );
  if (partialRows.length > 0) {
    gaps.push({
      code: "partial_dates",
      items: partialRows.map((row) => rowLabel(row, lang)),
      count: partialRows.length,
    });
  }
  const unmappedRows = activeRows.filter(
    (row) => row.mapped_antigens.length === 0 && !isConfirmedExtraRow(row),
  );
  if (unmappedRows.length > 0) {
    gaps.push({
      code: "unmapped_vaccines",
      items: unmappedRows.map((row) => rowLabel(row, lang)),
      count: unmappedRows.length,
    });
  }
  const notedRows = activeRows.filter((row) => hasUnresolvedRowNote(row.notes));
  if (notedRows.length > 0) {
    gaps.push({
      code: "unverified_notes",
      items: notedRows.map((row) => {
        const noteText = lang
          ? localizeBookletNote(row.notes!, lang)
          : unwrapOuterParens(row.notes!);
        return `${rowLabel(row, lang)} (${noteText})`;
      }),
      count: notedRows.length,
    });
  }
  if (p.extraction_warning_codes?.includes("page")) {
    gaps.push({ code: "unclear_page", items: [], count: 1 });
  }
  const patientNotes = [
    p.patient_extracted.allergies.value?.trim(),
    p.patient_extracted.remarks.value?.trim(),
  ].filter((note): note is string => Boolean(note) && !isNegativePatientNote(note));
  if (patientNotes.length > 0) {
    gaps.push({
      code: "patient_notes",
      items: patientNotes,
      count: patientNotes.length,
    });
  }
  return gaps;
}

/** True when document-level vaccination history is unknown or incomplete (no record, ignored rows, or unclear pages). */
export function isHistoryIncomplete(p: VaccineSessionPayload): boolean {
  const status = inferHistoryStatus(p);
  if (status === "unknown_no_booklet") return true;
  if (status !== "partial_booklet") return false;
  const activeRows = p.vaccinations_extracted.filter((row) => !row.ignored);
  const hadIgnoredRows =
    Boolean(p.has_ignored_entries) || p.vaccinations_extracted.some((row) => row.ignored);
  const bd = p.patient_extracted.birth_date;
  const hasConfirmedBirth = Boolean(bd.value) && (!bd.needs_review || bd.verified_by_pharmacist);
  const hasUnclearPage = p.extraction_warning_codes?.includes("page") ?? false;
  return !hasConfirmedBirth || activeRows.length === 0 || hadIgnoredRows || hasUnclearPage;
}

/** Safety rule: unasked clinical questions start as null (never false). Only the prescription starts as false. */
export function emptyTriage(): PharmacistTriage {
  return {
    is_pregnant: null,
    is_immunocompromised: null,
    has_autoimmune_disease: null,
    has_chronic_condition: null,
    risk_conditions: [],
    has_severe_vaccine_allergy: null,
    has_acute_severe_illness: null,
    is_post_exposure: null,
    has_medical_prescription: false,
    lives_or_visits_fsme_risk_area: null,
    close_contact_infant_under_6m: null,
    has_confirmed_covid19_infection_last_six_months: null,
  };
}

/** Keep reviewed clinical text and its uncertainty; omit images and explicitly ignored rows. */
export function toWirePayload(p: VaccineSessionPayload): VaccineSessionPayload {
  const hadIgnoredRows =
    Boolean(p.has_ignored_entries) || p.vaccinations_extracted.some((row) => row.ignored);
  return {
    ...p,
    session_context: p.session_context,
    pharmacist_triage: p.pharmacist_triage,
    patient_extracted: p.patient_extracted,
    booklet_pages: p.booklet_pages.map(({ src: _src, ...rest }) => rest),
    vaccinations_extracted: p.vaccinations_extracted
      .filter((v) => !v.ignored)
      .map(
        ({
          ignored: _ignored,
          date_inferred_from: _dateInferredFrom,
          ocr_confidence: _ocrConfidence,
          ...rest
        }) => rest,
      ),
    has_ignored_entries: hadIgnoredRows,
  };
}
