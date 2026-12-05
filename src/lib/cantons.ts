import data from "@/data/cantons_2027.json";
import type { VaccineKey } from "@/types/contract";

export interface CantonRule {
  p: "Y" | "N" | "F";
  minAge: number | null;
  note: string | null;
  source: string | null;
  url: string | null;
  date: string | null;
}
export interface Canton {
  name: string;
  conditions: string;
  rules: Partial<Record<VaccineKey, CantonRule>>;
}
// Frozen 02.12.2026 cantonal table from the GSK data pack (02_Cantonal_table.xlsx).
export const CANTONS = data as Record<string, Canton>;
export const CANTON_CODES = Object.keys(CANTONS).sort();
