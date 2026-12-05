import type { DatePrecision } from "@/types/contract";

/** Verified upper bound on human lifespan (122 years; Swiss record ~112 years). */
export const MAX_HUMAN_LIFESPAN_YEARS = 122;
/** Century-rollover window used when no date of birth is known (>99.9% of Swiss population). */
export const TYPICAL_MAX_AGE_YEARS = 100;

export type DateInferenceBasis =
  | "birth_date"
  | "max_lifespan"
  | "rolling_century"
  | "ambiguous"
  | "out_of_range";

export interface DateInferenceOptions {
  birthIso?: string | null;
  referenceDate?: string;
}

const DEFAULT_REFERENCE_DATE = "2026-12-05";

/** Parses Swiss dd.mm.yyyy into ISO yyyy-mm-dd, or null when invalid. */
export function parseSwissDate(input: string): string | null {
  const m = /^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})$/.exec(input.trim());
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  return validIsoDate(y, mo, d);
}

function validIsoDate(year: number, month: number, day: number): string | null {
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** ISO yyyy-mm-dd → dd.mm.yyyy */
export function formatSwissDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

export interface ParsedRawDate {
  date_parsed: string | null;
  date_year: number | null;
  date_month: number | null;
  date_precision: DatePrecision;
  /** Set to true when a two-digit year was expanded to four digits. */
  year_inferred?: boolean;
  /** Explains how a two-digit year was inferred (or why it could not be resolved safely). */
  inference_basis?: DateInferenceBasis;
  /** Confidence cap reflecting educated-guess uncertainty for two-digit years. */
  confidence_factor?: number;
}

/** True when a raw Swiss date uses a two-digit year (dd.mm.yy or mm.yy). */
export function isTwoDigitYearRaw(raw: string): boolean {
  const s = raw.trim();
  return /^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{2})$/.test(s) || /^(\d{1,2})\s*\.\s*(\d{2})$/.test(s);
}

interface YearResolution {
  year: number | null;
  iso: string | null;
  basis: DateInferenceBasis | null;
  confidenceFactor: number;
}

/**
 * Resolves a two-digit booklet year (`00`–`99`) without inventing a day or month.
 * 1. When `birthIso` is known, constrains candidates strictly to `[birthIso, referenceDate]`.
 *    - 1 valid candidate -> unique within patient lifetime (confidence cap 0.92).
 *    - 2 valid candidates (patient aged 100+) -> fails closed as `ambiguous` (0.40).
 *    - 0 valid candidates (before birth or after reference date) -> `out_of_range` (0.30).
 * 2. When `birthIso` is unknown, constrains candidates to the global max lifespan window (122 years):
 *    - 1 valid candidate (e.g. `.92` -> 1992, `.01` -> 2001) -> `max_lifespan` (0.85).
 *    - 2 valid candidates (e.g. `.15` -> 1915 vs 2015) -> picks the single candidate inside the
 *      100-year Swiss rolling window as an educated guess (`rolling_century`, confidence cap 0.75).
 */
export function resolveTwoDigitYear(
  yy: number,
  month: number,
  day: number | null,
  options: DateInferenceOptions = {},
): YearResolution {
  const refIso = options.referenceDate ?? DEFAULT_REFERENCE_DATE;
  const refYear = Number(refIso.slice(0, 4));
  const refYm = refIso.slice(0, 7);
  const birthIso = options.birthIso ?? null;
  const birthYm = birthIso ? birthIso.slice(0, 7) : null;

  const currentCentury = Math.floor(refYear / 100) * 100;
  const candidateYears = [currentCentury - 200 + yy, currentCentury - 100 + yy, currentCentury + yy].filter(
    (y) => y > 0,
  );

  const buildCandidate = (year: number): { year: number; iso: string | null; key: string } | null => {
    if (day !== null) {
      const iso = validIsoDate(year, month, day);
      return iso ? { year, iso, key: iso } : null;
    }
    if (month < 1 || month > 12) return null;
    const ym = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    return { year, iso: null, key: ym };
  };

  const upperBound = day !== null ? refIso : refYm;
  const validCandidates = candidateYears
    .map(buildCandidate)
    .filter((c): c is NonNullable<typeof c> => c !== null);

  if (validCandidates.length === 0) {
    return { year: null, iso: null, basis: null, confidenceFactor: 0 };
  }

  if (birthIso) {
    const lowerBound = day !== null ? birthIso : birthYm!;
    const inLifetime = validCandidates.filter((c) => c.key >= lowerBound && c.key <= upperBound);
    if (inLifetime.length === 1) {
      return {
        year: inLifetime[0]!.year,
        iso: inLifetime[0]!.iso,
        basis: "birth_date",
        confidenceFactor: 0.92,
      };
    }
    if (inLifetime.length > 1) {
      return { year: null, iso: null, basis: "ambiguous", confidenceFactor: 0.4 };
    }
    return { year: null, iso: null, basis: "out_of_range", confidenceFactor: 0.3 };
  }

  const minLifespanYear = refYear - MAX_HUMAN_LIFESPAN_YEARS;
  const minLifespanBound =
    day !== null
      ? `${String(minLifespanYear).padStart(4, "0")}${refIso.slice(4)}`
      : `${String(minLifespanYear).padStart(4, "0")}${refIso.slice(4, 7)}`;
  const inLifespan = validCandidates.filter((c) => c.key >= minLifespanBound && c.key <= upperBound);

  if (inLifespan.length === 1) {
    return {
      year: inLifespan[0]!.year,
      iso: inLifespan[0]!.iso,
      basis: "max_lifespan",
      confidenceFactor: 0.85,
    };
  }
  if (inLifespan.length > 1) {
    const minTypicalYear = refYear - TYPICAL_MAX_AGE_YEARS;
    const minTypicalBound =
      day !== null
        ? `${String(minTypicalYear).padStart(4, "0")}${refIso.slice(4)}`
        : `${String(minTypicalYear).padStart(4, "0")}${refIso.slice(4, 7)}`;
    const inTypical = inLifespan.filter((c) => c.key > minTypicalBound);
    if (inTypical.length === 1) {
      return {
        year: inTypical[0]!.year,
        iso: inTypical[0]!.iso,
        basis: "rolling_century",
        confidenceFactor: 0.75,
      };
    }
    return { year: null, iso: null, basis: "ambiguous", confidenceFactor: 0.4 };
  }
  return { year: null, iso: null, basis: "out_of_range", confidenceFactor: 0.3 };
}

/** Caps a reading's confidence to reflect two-digit year inference uncertainty (idempotent). */
export function applyDateInferenceConfidence(baseConfidence: number, parsed: ParsedRawDate): number {
  if (parsed.confidence_factor === undefined) return baseConfidence;
  return Math.round(Math.min(baseConfidence, parsed.confidence_factor) * 100) / 100;
}

/** Formats any parsed full or month-year date into canonical Swiss dd.mm.yyyy or mm.yyyy. */
export function formatNormalizedDate(parsed: ParsedRawDate): string | null {
  if (parsed.date_parsed) return formatSwissDate(parsed.date_parsed);
  if (parsed.date_precision === "month_year" && parsed.date_month && parsed.date_year) {
    return `${String(parsed.date_month).padStart(2, "0")}.${parsed.date_year}`;
  }
  return null;
}

/** Interprets what the pharmacist typed in a booklet date cell. Never invents a day or month. */
export function parseRawDate(raw: string, options?: DateInferenceOptions): ParsedRawDate {
  const s = raw.trim();
  const full = parseSwissDate(s);
  if (full) {
    const [y, m] = full.split("-");
    return { date_parsed: full, date_year: Number(y), date_month: Number(m), date_precision: "full" };
  }
  const fullShort = /^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{2})$/.exec(s);
  if (fullShort) {
    const d = Number(fullShort[1]);
    const mo = Number(fullShort[2]);
    const yy = Number(fullShort[3]);
    const resolved = resolveTwoDigitYear(yy, mo, d, options);
    if (resolved.year !== null && resolved.iso !== null && resolved.basis) {
      return {
        date_parsed: resolved.iso,
        date_year: resolved.year,
        date_month: mo,
        date_precision: "full",
        year_inferred: true,
        inference_basis: resolved.basis,
        confidence_factor: resolved.confidenceFactor,
      };
    }
    return {
      date_parsed: null,
      date_year: null,
      date_month: null,
      date_precision: "illegible",
      ...(resolved.basis
        ? { inference_basis: resolved.basis, confidence_factor: resolved.confidenceFactor }
        : {}),
    };
  }
  const my = /^(\d{1,2})\s*\.\s*(\d{4})$/.exec(s);
  if (my && Number(my[1]) >= 1 && Number(my[1]) <= 12) {
    return { date_parsed: null, date_year: Number(my[2]), date_month: Number(my[1]), date_precision: "month_year" };
  }
  const myShort = /^(\d{1,2})\s*\.\s*(\d{2})$/.exec(s);
  if (myShort && Number(myShort[1]) >= 1 && Number(myShort[1]) <= 12) {
    const mo = Number(myShort[1]);
    const yy = Number(myShort[2]);
    const resolved = resolveTwoDigitYear(yy, mo, null, options);
    if (resolved.year !== null && resolved.basis) {
      return {
        date_parsed: null,
        date_year: resolved.year,
        date_month: mo,
        date_precision: "month_year",
        year_inferred: true,
        inference_basis: resolved.basis,
        confidence_factor: resolved.confidenceFactor,
      };
    }
    return {
      date_parsed: null,
      date_year: null,
      date_month: null,
      date_precision: "illegible",
      ...(resolved.basis
        ? { inference_basis: resolved.basis, confidence_factor: resolved.confidenceFactor }
        : {}),
    };
  }
  const yo = /^(\d{4})$/.exec(s);
  if (yo) return { date_parsed: null, date_year: Number(yo[1]), date_month: null, date_precision: "year_only" };
  return { date_parsed: null, date_year: null, date_month: null, date_precision: "illegible" };
}

export function ageOn(birthIso: string, refIso: string): number {
  const [by, bm, bd] = birthIso.split("-").map(Number);
  const [ry, rm, rd] = refIso.split("-").map(Number);
  if (!by || !bm || !bd || !ry || !rm || !rd) return 0;
  let a = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) a--;
  return a;
}

export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-");
  return `${Number(y) + years}-${m}-${d}`;
}

/** Auto-formats typed digits as dd.mm.yyyy while typing (e.g. "1106" → "11.06"). */
export function maskSwissDate(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}.${d.slice(2)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`;
}
