import type { VaccinationEntry } from "@/types/contract";

export const UNCERTAIN_NOTE_PATTERN =
  /[?…]|\.\.|\[(?:illegible|unclear|illisible|unleserlich)\]|(?<![\p{L}\p{N}_])(?:lt\.?\s*pat(?:ient(?:in)?)?|laut\s+pat(?:ient(?:in)?)?|gem[aä]ss\s+pat(?:ient(?:in)?)?|(?:selon|d[’']apr[èe]s)\s+(?:(?:le|la)\s+)?patiente?|rapport[ée]e?|patient[- ]reported|recopi[ée]e?|abgeschrieben|übertragen|check|unreadable|illegible|unclear|smudged|illisible|unleserlich|react(?:ion)?|anaphyla\w*|allerg\w*|contraind\w*|abklär\w*|clarif\w*|prüf\w*|vérif\w*|verif\w*|specialist|follow-?up)(?![\p{L}\p{N}_])/iu;

const NEGATIVE_PATIENT_NOTE =
  /^(?:keine(?:\s+(?:bekannt(?:e[n]?)?|allergien?|bemerkungen?))?|nein|no(?:\s+(?:known\s+)?(?:allerg(?:y|ies)|remarks?))?|none|nothing|nil|n\/a|na|aucune?(?:\s+(?:allergie|remarque)s?)?|néant|neant|ras|r\.a\.s\.|rien\s+[àa]\s+signaler|nessun[ao]?(?:\s+(?:allergia|osservazione))?|niente|nulla|[-—/0]+)[.!]*$/iu;

export function hasUncertainText(text: string | null | undefined): boolean {
  return Boolean(text && UNCERTAIN_NOTE_PATTERN.test(text));
}

export function isNegativePatientNote(text: string | null | undefined): boolean {
  const trimmed = text?.trim();
  return Boolean(trimmed && NEGATIVE_PATIENT_NOTE.test(trimmed));
}

export const OTHER_VACCINE_ANTIGEN = "OTHER";

export function isOtherVaccineSelection(antigens: readonly string[]): boolean {
  return antigens.length === 1 && antigens[0] === OTHER_VACCINE_ANTIGEN;
}

/** True when a row is a readable non-evaluated / extra vaccine (e.g. travel vaccine) confirmed by the pharmacist. */
export function isConfirmedExtraRow(row: VaccinationEntry): boolean {
  return (
    (row.mapped_antigens.length === 0 || isOtherVaccineSelection(row.mapped_antigens)) &&
    row.verified_by_pharmacist &&
    row.read_status !== "unverifiable" &&
    Boolean(row.vaccine_raw.trim()) &&
    !hasUncertainText(row.vaccine_raw)
  );
}

/** True when a row's clinical notes still require pharmacist clarification. */
export function rowHasUncertainNotes(row: VaccinationEntry): boolean {
  return Boolean(row.notes?.trim()) && (!row.verified_by_pharmacist || hasUncertainText(row.notes));
}
