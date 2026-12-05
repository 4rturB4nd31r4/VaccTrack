import type { DatePrecision } from "@/types/contract";

/** Parses Swiss dd.mm.yyyy into ISO yyyy-mm-dd, or null when invalid. */
export function parseSwissDate(input: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(input.trim());
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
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
}

/** Interprets what the pharmacist typed in a booklet date cell. Never invents a day or month. */
export function parseRawDate(raw: string): ParsedRawDate {
  const s = raw.trim();
  const full = parseSwissDate(s);
  if (full) {
    const [y, m] = full.split("-");
    return { date_parsed: full, date_year: Number(y), date_month: Number(m), date_precision: "full" };
  }
  const my = /^(\d{1,2})\.(\d{4})$/.exec(s);
  if (my && Number(my[1]) >= 1 && Number(my[1]) <= 12) {
    return { date_parsed: null, date_year: Number(my[2]), date_month: Number(my[1]), date_precision: "month_year" };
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
