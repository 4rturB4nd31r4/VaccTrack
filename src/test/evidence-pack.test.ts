import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import corpus from "@/data/gsk_pdf_pages.json";
import { CANTON_CODES } from "@/lib/cantons";
import { EvidencePackError, loadEvaluationEvidence } from "@/server/evidence-pack";
import { CORE_VACCINES } from "@/types/contract";

const root = process.cwd();
let temporaryRoot: string | undefined;

function rows(file: string, sheet: string) {
  const workbook = XLSX.read(readFileSync(resolve(root, "GSK_Data_Pack", file)), { type: "buffer" });
  return XLSX.utils.sheet_to_json<(string | number | null)[]>(workbook.Sheets[sheet]!, { header: 1, defval: null, blankrows: true });
}

function temporaryPack() {
  temporaryRoot = mkdtempSync(resolve(tmpdir(), "gsk-evidence-test-"));
  for (const entry of [...corpus.workbooks, ...corpus.documents]) {
    const destination = resolve(temporaryRoot, "GSK_Data_Pack", entry.file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(resolve(root, "GSK_Data_Pack", entry.file), destination);
  }
  vi.spyOn(process, "cwd").mockReturnValue(temporaryRoot);
  return resolve(temporaryRoot, "GSK_Data_Pack");
}

afterEach(() => {
  vi.restoreAllMocks();
  if (temporaryRoot) rmSync(temporaryRoot, { recursive: true, force: true });
  temporaryRoot = undefined;
});

describe("GSK evaluation evidence", () => {
  it("sends only the selected canton's exact workbook rules for every one of 26 cantons", () => {
    const rules = rows("02_Cantonal_table.xlsx", "Rules");
    const cantons = rows("02_Cantonal_table.xlsx", "Cantons");
    expect(CANTON_CODES).toHaveLength(26);
    for (const canton of CANTON_CODES) {
      const evidence = loadEvaluationEvidence(canton, CORE_VACCINES);
      const scopedItems = evidence.items.filter((item) => /^T01:(Rules|Cantons):/.test(item.id));
      expect(scopedItems).toHaveLength(9);
      expect(scopedItems.every((item) => item.passage.includes(`Canton: ${canton}\n`))).toBe(true);
      const cantonIndex = cantons.findIndex((row) => row[0] === canton);
      expect(evidence.cantonal_conditions_evidence_id).toBe(`T01:Cantons:${cantonIndex + 1}`);
      expect(scopedItems.find((item) => item.id === evidence.cantonal_conditions_evidence_id)?.passage)
        .toContain(String(cantons[cantonIndex]?.[2]));

      for (const rule of evidence.cantonal_rules) {
        const excelRow = Number(rule.evidence_id.split(":").at(-1));
        const source = rules[excelRow - 1]!;
        expect(rule).toMatchObject({
          canton: source[1], permission: source[4], min_age: source[5] ? Number(source[5]) : null,
          prescription: source[6], note: source[7], pharmasuisse_comparison: source[8],
          verification_status: source[9], source: source[10], source_url: source[11], source_date: source[12],
        });
        const item = scopedItems.find((candidate) => candidate.id === rule.evidence_id)!;
        expect(item.locator).toBe(`02_Cantonal_table.xlsx · Rules!A${excelRow}:M${excelRow}`);
        for (const value of source) if (value !== null && value !== "") expect(item.passage).toContain(String(value));
      }
      expect(evidence.items.some((item) => item.locator.includes("Overview!"))).toBe(false);
      const pharmaSuisse = evidence.items.filter((item) => item.source_id === "D04");
      expect(pharmaSuisse).toHaveLength(1);
      expect(pharmaSuisse[0]?.passage).toMatch(/^Wichtig: Es gelten übergeordnet immer die kantonalen Bestimmungen\./);
      expect(pharmaSuisse[0]?.passage).not.toMatch(/\bAG\s+16|\bZH\s+16|Meningo-/);
    }
  });

  it("narrows vaccine rows and documents while retaining shared contraindications and exact schedule context", () => {
    const evidence = loadEvaluationEvidence("ZH", ["fsme", "fsme"]);
    expect(evidence.requested_vaccines).toEqual(["fsme"]);
    expect(evidence.cantonal_rules).toHaveLength(1);
    expect(evidence.items.filter((item) => item.id.startsWith("T01:Rules:"))).toHaveLength(1);
    expect(evidence.metadata.map((record) => record.source_id)).toEqual(["D01", "D02", "D03", "D04", "T01"]);
    expect(evidence.items.some((item) => item.source_id === "D05")).toBe(false);
    const safety = evidence.items.find((item) => item.id === "D01:p43");
    expect(safety?.passage).toContain("Kontraindikationen für alle Impfungen");
    expect(evidence.items.find((item) => item.id === "D01:p22")?.passage).toContain("Eine Auffrischimpfung wird alle 10 Jahre empfohlen.");
    expect(evidence.items.some((item) => item.id === "D02:p14")).toBe(true);
    expect(evidence.items.some((item) => item.id === "D03:p4")).toBe(true);
    expect(evidence.items.some((item) => item.id.startsWith("T01:National_2027:"))).toBe(true);
    expect(evidence.items.some((item) => item.id.startsWith("M01:Notes:"))).toBe(true);
  });

  it("includes dedicated RSV guidance and shared safety pages for each supported vaccine", () => {
    for (const vaccine of CORE_VACCINES) {
      const evidence = loadEvaluationEvidence("VD", [vaccine]);
      for (const page of [6, 7, 32, 33, 34, 43, 45]) expect(evidence.items.some((item) => item.id === `D01:p${page}`)).toBe(true);
      expect(evidence.items.filter((item) => item.source_id === "D05")).toHaveLength(vaccine === "rsv" ? 12 : 0);
    }
  });

  it("retains authoritative metadata, full PDF page text, hashes and unique citation identifiers", () => {
    const evidence = loadEvaluationEvidence("NE", CORE_VACCINES);
    const sourceRows = rows("04_Sources_metadata.xlsx", "Sources");
    expect(new Set(evidence.items.map((item) => item.id)).size).toBe(evidence.items.length);
    for (const metadata of evidence.metadata) {
      const sourceIndex = sourceRows.findIndex((row) => row[0] === metadata.source_id);
      const source = sourceRows[sourceIndex]!;
      expect(metadata).toMatchObject({ file: source[2], document: source[3], version: source[7], url: source[9], retrieved_on: source[10] });
      expect(metadata.locator).toBe(`04_Sources_metadata.xlsx · Sources!A${sourceIndex + 1}:K${sourceIndex + 1}`);
    }
    for (const item of evidence.items.filter((entry) => /^D0[1235]:p\d+$/.test(entry.id))) {
      const pageNumber = Number(item.id.split(":p")[1]);
      const document = corpus.documents.find((record) => record.source_id === item.source_id)!;
      const page = document.pages.find((entry) => entry.page === pageNumber)!;
      expect(item.passage).toBe(page.passage);
      expect(createHash("sha256").update(item.passage).digest("hex")).toBe(page.sha256);
      expect(item.locator).toContain(`PDF p. ${pageNumber}`);
    }
    for (const file of evidence.provenance.files) {
      expect(createHash("sha256").update(readFileSync(resolve(root, "GSK_Data_Pack", file.file))).digest("hex")).toBe(file.sha256);
    }
  });

  it("fails closed for unknown cantons, empty scope and missing local sources", () => {
    expect(() => loadEvaluationEvidence("XX", ["fsme"])).toThrow(EvidencePackError);
    expect(() => loadEvaluationEvidence("ZH", [])).toThrow(EvidencePackError);
    const pack = temporaryPack();
    rmSync(resolve(pack, "02_Cantonal_table.xlsx"));
    expect(() => loadEvaluationEvidence("ZH", ["fsme"])).toThrow("Missing evidence source");
  });

  it("rejects stale workbooks before sending any mismatched legal rules", () => {
    const pack = temporaryPack();
    const file = resolve(pack, "02_Cantonal_table.xlsx");
    writeFileSync(file, Buffer.concat([readFileSync(file), Buffer.from("changed")]));
    expect(() => loadEvaluationEvidence("ZH", ["fsme"])).toThrow("Stale evidence corpus");
  });

  it("rejects a changed PDF instead of citing obsolete generated passages", () => {
    const pack = temporaryPack();
    const file = resolve(pack, corpus.documents.find((record) => record.source_id === "D01")!.file);
    writeFileSync(file, Buffer.concat([readFileSync(file), Buffer.from("changed")]));
    expect(() => loadEvaluationEvidence("ZH", ["fsme"])).toThrow("Stale evidence corpus");
  });
});
