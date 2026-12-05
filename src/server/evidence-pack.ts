import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import corpus from "@/data/gsk_pdf_pages.json";
import { CORE_VACCINES, type Citation, type VaccineKey } from "@/types/contract";

export interface EvidenceItem extends Citation {
  /** Unique, server-owned identifier. The provider may only cite supplied IDs. */
  id: string;
  locator: string;
}

export interface EvidenceMetadata {
  source_id: string;
  folder: string;
  file: string;
  document: string;
  publisher: string;
  type: string;
  language: string;
  version: string;
  purpose: string;
  url: string;
  retrieved_on: string;
  locator: string;
}

export interface CantonalEvidenceRule {
  vaccine_key: VaccineKey;
  evidence_id: string;
  canton: string;
  permission: string;
  min_age: number | null;
  prescription: string;
  note: string;
  pharmasuisse_comparison: string;
  verification_status: string;
  source: string;
  source_url: string;
  source_date: string;
}

export interface EvaluationEvidence {
  canton: string;
  requested_vaccines: VaccineKey[];
  metadata: EvidenceMetadata[];
  items: EvidenceItem[];
  cantonal_rules: CantonalEvidenceRule[];
  cantonal_conditions_evidence_id: string;
  provenance: {
    corpus_version: number;
    extraction: string;
    files: { file: string; sha256: string }[];
  };
  limitations: string[];
}

/** A stale or incomplete pack must never silently fall back to model knowledge. */
export class EvidencePackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvidencePackError";
  }
}

const VACCINE_LABELS: Record<VaccineKey, string> = {
  influenza: "Influenza",
  covid19: "COVID-19",
  fsme: "TBE (FSME)",
  herpes_zoster: "Herpes zoster (shingles)",
  dt_dtpa: "Diphtheria-tetanus-pertussis booster (± polio)",
  pneumococcal: "Pneumococcal",
  meningococcal: "Meningococcal",
  rsv: "RSV",
};

// Physical PDF page numbers, reviewed against the frozen documents. Whole pages
// retain table footnotes and neighbouring qualifications; no keyword-only snippets.
// Shared: terminology, schedules/footnotes, risk and pregnancy tables, contacts,
// contraindications, coadministration, intervals and serological uncertainty.
const COMMON_PLAN_PAGES = [5, 6, 7, 8, 32, 33, 34, 35, 36, 37, 38, 39, 43, 44, 45];
const PLAN_PAGES: Record<VaccineKey, number[]> = {
  influenza: [15, 24, 25],
  covid19: [15, 29, 30],
  fsme: [22],
  herpes_zoster: [15, 23, 24],
  dt_dtpa: [9, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 26, 42],
  pneumococcal: [1, 2, 11, 15, 16, 26, 27, 28],
  meningococcal: [12, 13, 14, 16, 17, 18, 19, 25, 26],
  rsv: [1, 2, 9, 10, 22, 28, 29],
};
const REIMBURSEMENT_PAGES: Record<VaccineKey, number[]> = {
  influenza: [6, 7],
  covid19: [17, 18],
  fsme: [14],
  herpes_zoster: [19],
  dt_dtpa: [4, 5],
  pneumococcal: [10, 11],
  meningococcal: [12, 13],
  rsv: [], // RSV is addressed by the dedicated bulletin, never inferred from silence.
};

type Cell = string | number | boolean | null;
type SheetRow = { row: number; cells: Cell[] };
const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");

function checkedBytes(file: string, expectedHash: string): Buffer {
  let bytes: Buffer;
  try {
    bytes = readFileSync(resolve(process.cwd(), "GSK_Data_Pack", file));
  } catch {
    throw new EvidencePackError(`Missing evidence source: ${file}`);
  }
  if (sha256(bytes) !== expectedHash) {
    throw new EvidencePackError(`Stale evidence corpus for ${file}; regenerate and review PDF page selections.`);
  }
  return bytes;
}

function workbook(file: string): XLSX.WorkBook {
  const manifest = corpus.workbooks.find((entry) => entry.file === file);
  if (!manifest) throw new EvidencePackError(`Workbook missing from evidence manifest: ${file}`);
  try {
    return XLSX.read(checkedBytes(file, manifest.sha256), { type: "buffer" });
  } catch (error) {
    if (error instanceof EvidencePackError) throw error;
    throw new EvidencePackError(`Unreadable evidence workbook: ${file}`);
  }
}

function sheetRows(book: XLSX.WorkBook, name: string): SheetRow[] {
  const sheet = book.Sheets[name];
  if (!sheet) throw new EvidencePackError(`Missing evidence worksheet: ${name}`);
  return XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, defval: null, blankrows: true })
    .map((cells, index) => ({ row: index + 1, cells }));
}

function cell(row: SheetRow, index: number): string {
  return String(row.cells[index] ?? "");
}

function rowPassage(row: SheetRow, headers: SheetRow): string {
  return headers.cells.map((header, index) => `${header}: ${cell(row, index) || "(empty)"}`).join("\n");
}

/** Read the actual pack on each evaluation. Only this canton's legal rows leave the server. */
export function loadEvaluationEvidence(canton: string, vaccines: VaccineKey[]): EvaluationEvidence {
  if (!/^[A-Z]{2}$/.test(canton) || vaccines.length === 0 || vaccines.some((key) => !CORE_VACCINES.includes(key))) {
    throw new EvidencePackError("Invalid evidence scope");
  }
  const requested = [...new Set(vaccines)];
  const table = workbook("02_Cantonal_table.xlsx");
  const metadataBook = workbook("04_Sources_metadata.xlsx");
  const metadataRows = sheetRows(metadataBook, "Sources");
  const selectedIds = ["D01", "D02", "D03", "D04", ...(requested.includes("rsv") ? ["D05"] : []), "T01"];
  const metadata = selectedIds.map((id): EvidenceMetadata => {
    const matches = metadataRows.filter((row) => cell(row, 0) === id);
    const row = matches[0];
    if (matches.length !== 1 || !row) throw new EvidencePackError(`Invalid metadata for ${id}`);
    return {
      source_id: id, folder: cell(row, 1), file: cell(row, 2), document: cell(row, 3),
      publisher: cell(row, 4), type: cell(row, 5), language: cell(row, 6), version: cell(row, 7),
      purpose: cell(row, 8), url: cell(row, 9), retrieved_on: cell(row, 10),
      locator: `04_Sources_metadata.xlsx · Sources!A${row.row}:K${row.row}`,
    };
  });
  const documents = new Map(metadata.map((record) => [record.source_id, record]));
  const items: EvidenceItem[] = [];
  const sourceFiles = [...corpus.workbooks];

  function add(id: string, sourceId: string, locator: string, passage: string, url?: string): void {
    const source = documents.get(sourceId);
    if (!source || !passage.trim()) throw new EvidencePackError(`Incomplete evidence: ${id}`);
    items.push({
      id, source_id: sourceId, document: source.document, version: source.version,
      // Preserve the authoritative Date / version cell rather than inventing dates.
      date: source.version, url: url ?? source.url, locator, passage,
    });
  }

  const cantonRows = sheetRows(table, "Cantons");
  const cantonMatches = cantonRows.filter((row) => cell(row, 0) === canton);
  const cantonRow = cantonMatches[0];
  const cantonHeader = cantonRows[0];
  if (cantonMatches.length !== 1 || !cantonRow || !cantonHeader) throw new EvidencePackError(`Unknown or duplicate canton: ${canton}`);
  const conditionsId = `T01:Cantons:${cantonRow.row}`;
  add(conditionsId, "T01", `02_Cantonal_table.xlsx · Cantons!A${cantonRow.row}:H${cantonRow.row}`,
    rowPassage(cantonRow, cantonHeader), cell(cantonRow, 4));

  const ruleRows = sheetRows(table, "Rules");
  const ruleHeader = ruleRows[0];
  if (!ruleHeader) throw new EvidencePackError("Missing Rules headers");
  const cantonalRules = requested.map((key): CantonalEvidenceRule => {
    const matches = ruleRows.filter((row) => cell(row, 1) === canton && cell(row, 3) === VACCINE_LABELS[key]);
    const row = matches[0];
    if (matches.length !== 1 || !row) throw new EvidencePackError(`Missing or duplicate rule for ${canton}/${key}`);
    const evidenceId = `T01:Rules:${row.row}`;
    add(evidenceId, "T01", `02_Cantonal_table.xlsx · Rules!A${row.row}:M${row.row}`,
      rowPassage(row, ruleHeader), cell(row, 11));
    const age = cell(row, 5) === "" ? null : Number(cell(row, 5));
    if (age !== null && (!Number.isFinite(age) || age < 0)) throw new EvidencePackError(`Invalid minimum age for ${canton}/${key}`);
    return {
      vaccine_key: key, evidence_id: evidenceId, canton, permission: cell(row, 4), min_age: age,
      prescription: cell(row, 6), note: cell(row, 7), pharmasuisse_comparison: cell(row, 8),
      verification_status: cell(row, 9), source: cell(row, 10), source_url: cell(row, 11), source_date: cell(row, 12),
    };
  });

  // Overview is intentionally excluded: it duplicates Rules and contains 26 cantons.
  for (const row of sheetRows(table, "README")) {
    if (cell(row, 0).trim()) add(`T01:README:${row.row}`, "T01", `02_Cantonal_table.xlsx · README!A${row.row}`, cell(row, 0), "");
  }
  const nationalRows = sheetRows(table, "National_2027");
  const nationalHeader = nationalRows[0];
  if (!nationalHeader) throw new EvidencePackError("Missing national rules");
  for (const row of nationalRows.slice(1)) {
    add(`T01:National_2027:${row.row}`, "T01", `02_Cantonal_table.xlsx · National_2027!A${row.row}:C${row.row}`,
      rowPassage(row, nationalHeader), cell(row, 2).match(/https:\/\/\S+/)?.[0] ?? "");
  }

  // Metadata Notes are explicitly labelled as pack instructions, not a clinical guideline.
  for (const row of sheetRows(metadataBook, "Notes")) {
    const passage = cell(row, 0).trim();
    if (passage) items.push({
      id: `M01:Notes:${row.row}`, source_id: "M01", document: "GSK Data Pack – Sources metadata",
      version: "Pack metadata", date: "", url: "", locator: `04_Sources_metadata.xlsx · Notes!A${row.row}`, passage,
    });
  }

  const pageSelections: Record<string, number[]> = {
    D01: [...new Set([...COMMON_PLAN_PAGES, ...requested.flatMap((key) => PLAN_PAGES[key])])].sort((a, b) => a - b),
    D02: [...new Set([1, 2, 3, ...requested.flatMap((key) => REIMBURSEMENT_PAGES[key])])].sort((a, b) => a - b),
    D03: [1, 3, 4, 5],
    D04: [1],
    ...(requested.includes("rsv") ? { D05: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] } : {}),
  };
  for (const [sourceId, pages] of Object.entries(pageSelections)) {
    const stored = corpus.documents.find((document) => document.source_id === sourceId);
    const source = documents.get(sourceId);
    if (!stored || !source || stored.file !== `${source.folder}/${source.file}`) throw new EvidencePackError(`Missing PDF evidence for ${sourceId}`);
    checkedBytes(stored.file, stored.sha256);
    sourceFiles.push({ file: stored.file, sha256: stored.sha256 });
    for (const number of pages) {
      const page = stored.pages.find((entry) => entry.page === number);
      if (!page || sha256(page.passage) !== page.sha256) throw new EvidencePackError(`Missing or corrupted PDF page ${sourceId}:${number}`);
      if (sourceId === "D04") {
        // Coloured table cells do not survive PDF text extraction. Only transmit its
        // precedence disclaimer; the chosen canton permissions come from Rules.
        const disclaimer = page.passage.split("\n").find((line) => line.trimStart().startsWith("Wichtig:"));
        if (!disclaimer) throw new EvidencePackError("Missing pharmaSuisse precedence disclaimer");
        add("D04:p1:precedence", sourceId, `${source.file} · PDF p. 1 · Wichtig (general disclaimer only)`, disclaimer.trim(), `${source.url}#page=1`);
      } else {
        add(`${sourceId}:p${number}`, sourceId, `${source.file} · PDF p. ${number}`, page.passage,
          sourceId === "D05" ? source.url : `${source.url}#page=${number}`);
      }
    }
  }

  return {
    canton, requested_vaccines: requested, metadata, items, cantonal_rules: cantonalRules,
    cantonal_conditions_evidence_id: conditionsId,
    provenance: { corpus_version: corpus.format_version, extraction: corpus.extraction, files: sourceFiles },
    limitations: [
      "Frozen local GSK data pack; no live verification of subsequent changes. Respect each document's effective date, including the 2027 reimbursement rules.",
      "Whole physical PDF pages are selected by vaccine with shared contraindications, pregnancy, risk, coadministration and interval guidance. Some tables span pages; layout is preserved.",
      "pharmaSuisse's coloured all-canton table is not sent. Only its precedence disclaimer and the selected canton workbook rows are supplied; verification limitations remain visible.",
      "External product information and links referenced by the PDFs are not included. Abstain when a brand-specific interval, indication, contraindication or other necessary fact is not established by the supplied passages.",
    ],
  };
}
