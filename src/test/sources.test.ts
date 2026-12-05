import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { CANTONS, CANTON_CODES } from "@/lib/cantons";
import {
  getCantonalCitation,
  getCantonalGeneralCitation,
  getCantonalPrecedenceCitation,
  getFederalCitations,
  getVaccineCitations,
} from "@/server/sources";
import { CORE_VACCINES, type VaccineKey } from "@/types/contract";

function sheetRows(file: string, sheet: string) {
  const workbook = XLSX.read(readFileSync(`GSK_Data_Pack/${file}`), { type: "buffer" });
  return XLSX.utils.sheet_to_json<(string | number | null)[]>(workbook.Sheets[sheet]!, {
    header: 1,
    defval: null,
  });
}

const VACCINE_BY_LABEL = new Map<string, VaccineKey>([
  ["Influenza", "influenza"],
  ["COVID-19", "covid19"],
  ["TBE (FSME)", "fsme"],
  ["Herpes zoster (shingles)", "herpes_zoster"],
  ["Diphtheria-tetanus-pertussis booster (± polio)", "dt_dtpa"],
  ["Pneumococcal", "pneumococcal"],
  ["Meningococcal", "meningococcal"],
  ["RSV", "rsv"],
]);

describe("frozen citation provenance", () => {
  it("keeps every cantonal permission and citation aligned with the frozen workbook", () => {
    const [, ...rules] = sheetRows("02_Cantonal_table.xlsx", "Rules");
    const [, ...cantons] = sheetRows("02_Cantonal_table.xlsx", "Cantons");
    expect(CANTON_CODES).toHaveLength(26);
    expect(rules).toHaveLength(CANTON_CODES.length * CORE_VACCINES.length);

    for (const [index, row] of rules.entries()) {
      const [, code, , label, permission, age, prescription, note, , , , url] = row;
      const key = VACCINE_BY_LABEL.get(String(label));
      expect(key).toBeDefined();
      if (!key) continue;
      const citation = getCantonalCitation(String(code), key);
      expect(citation).toMatchObject({
        source_id: "T01",
        date: "2026-12-02",
        url,
        passage: [permission, age, prescription, note]
          .filter((cell) => cell !== null && cell !== "")
          .join("\n"),
      });
      const worksheetRow = index + 2;
      expect(citation?.locator).toContain(`Rules!E${worksheetRow}:H${worksheetRow}`);
      expect(CANTONS[String(code)]?.rules[key]?.minAge).toBe(age ? Number(age) : null);
    }

    for (const [index, row] of cantons.entries()) {
      const [code, , conditions, , url] = row;
      const citation = getCantonalGeneralCitation(String(code));
      expect(citation).toMatchObject({ passage: conditions, url });
      expect(citation?.locator).toContain(`Cantons!C${index + 2}`);
    }
  });

  it("links clinical and federal excerpts to the approved document versions", () => {
    const [, ...metadata] = sheetRows("04_Sources_metadata.xlsx", "Sources");
    const documents = new Map(metadata.map((row) => [row[0], row]));
    const citations = [
      ...CORE_VACCINES.flatMap(getVaccineCitations),
      ...getFederalCitations(true),
      getCantonalPrecedenceCitation(),
    ];

    for (const citation of citations) {
      const document = documents.get(citation.source_id);
      expect(document).toBeDefined();
      expect(citation.document).toBe(document?.[3]);
      expect(citation.version).toBe(document?.[7]);
      expect(citation.url.split("#")[0]).toBe(document?.[9]);
      expect(citation.locator).toMatch(/PDF p\. \d+/);
      expect(citation.passage.trim().length).toBeGreaterThan(15);
    }
  });
});
