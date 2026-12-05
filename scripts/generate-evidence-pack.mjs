/**
 * Rebuild the checked-in PDF page corpus from the unchanged GSK source files.
 * Run: node scripts/generate-evidence-pack.mjs [--check]
 * Requires Poppler's pdftotext locally, never at application runtime.
 * Review the page selections in src/server/evidence-pack.ts after changing PDFs.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import XLSX from "xlsx";

const root = fileURLToPath(new URL("../", import.meta.url));
const pack = resolve(root, "GSK_Data_Pack");
const output = resolve(root, "src/data/gsk_pdf_pages.json");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const metadata = XLSX.read(readFileSync(resolve(pack, "04_Sources_metadata.xlsx")), { type: "buffer" });
const rows = XLSX.utils.sheet_to_json(metadata.Sheets.Sources, { header: 1, defval: "" });
const documentIds = ["D01", "D02", "D03", "D04", "D05"];
const documents = await Promise.all(documentIds.map(async (source_id) => {
  const matches = rows.filter((row) => row[0] === source_id);
  if (matches.length !== 1) throw new Error(`Expected one metadata entry for ${source_id}`);
  const row = matches[0];
  const file = `${row[1]}/${row[2]}`;
  if (row[1] !== "01_Official_documents" || !/^[A-Za-z0-9_.-]+\.pdf$/.test(row[2])) {
    throw new Error(`Invalid document path for ${source_id}`);
  }
  const bytes = readFileSync(resolve(pack, file));
  const { stdout: text } = await promisify(execFile)("pdftotext", ["-layout", "-enc", "UTF-8", resolve(pack, file), "-"], {
    encoding: "utf8", maxBuffer: 5 * 1024 * 1024,
  });
  const split = text.split("\f");
  if (split.at(-1)?.trim() === "") split.pop();
  const pages = split.map((page, i) => {
    // Keep horizontal alignment and newlines for tables; discard PDF control characters.
    const passage = [...page].filter((c) => c === "\n" || c === "\t" || c.charCodeAt(0) >= 32)
      .join("").split("\n").map((line) => line.trimEnd()).join("\n").trim();
    if (passage.length < 50) throw new Error(`Empty/unreadable page ${source_id}:${i + 1}`);
    return { page: i + 1, passage, sha256: hash(passage) };
  });
  return { source_id, file, sha256: hash(bytes), page_count: pages.length, pages };
}));
const corpus = {
  format_version: 1,
  extraction: "pdftotext -layout -enc UTF-8; control characters removed; trailing whitespace trimmed; full physical PDF pages",
  workbooks: ["02_Cantonal_table.xlsx", "04_Sources_metadata.xlsx"].map((file) => ({
    file, sha256: hash(readFileSync(resolve(pack, file))),
  })),
  documents,
};
const serialized = `${JSON.stringify(corpus, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== serialized) throw new Error("Evidence corpus differs: regenerate and review page selections.");
  process.stdout.write("Evidence corpus matches the source files.\n");
} else {
  writeFileSync(output, serialized);
  process.stdout.write(`Wrote ${documents.reduce((total, doc) => total + doc.pages.length, 0)} PDF pages to src/data/gsk_pdf_pages.json\n`);
}
