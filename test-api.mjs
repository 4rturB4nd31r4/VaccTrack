import { readFile, readdir } from "node:fs/promises";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const language = process.env.LANGUAGE ?? "de";
const booklets = new URL("./GSK_Data_Pack/03_Vaccination_booklets/", import.meta.url);
const cases = Object.entries({ B1: "ZH", B2: "NE", B3: "BE", B4: "VS", B5: "VD" });

async function request(path, options) {
  const start = performance.now();
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(30_000),
    ...options,
  });
  const data = await response.json();
  const ms = Math.round(performance.now() - start);
  const timing = response.headers.get("server-timing");
  if (!response.ok) throw new Error(`${path} HTTP ${response.status} (${ms} ms): ${data.error}`);
  return { data, ms, timing };
}

const files = (await readdir(booklets)).sort();
const health = await request("/api/v1/health");
if (!health.data.ocr_configured) throw new Error("Configure VISION_OCR_API_URL and VISION_OCR_MODEL on the application server. For OpenAI, also set VISION_OCR_API_KEY.");

const measurements = [];
for (const [id, canton] of cases) {
  try {
    const form = new FormData();
    form.set("fictional_data_confirmed", "true");
    form.set("pharmacy_canton", canton);
    form.set("app_language", language);
    form.set("patient_language", language);
    for (const name of files.filter((file) => file.startsWith(id + "_"))) {
      const bytes = await readFile(new URL(name, booklets));
      form.append("images", new Blob([bytes], { type: "image/jpeg" }), name);
    }
    const extract = await request("/api/v1/extract", { method: "POST", body: form });
    const session = extract.data;
    console.log(id);
    console.table(session.vaccinations_extracted.map((row) => ({
      page: row.source_region?.page_index !== undefined ? row.source_region.page_index + 1 : row.id,
      vaccine: row.vaccine_raw, date: row.date_raw, parsed: row.date_parsed,
      needs_review: row.needs_review, confidence: row.confidence,
    })));
    // Assess the partial record without treating an uncertain transcription as confirmed.
    session.vaccinations_extracted = session.vaccinations_extracted.filter((row) =>
      !row.needs_review && row.read_status === "verified" && row.date_precision === "full" &&
      row.mapped_antigens.length > 0);
    if (session.patient_extracted.birth_date.needs_review) {
      Object.assign(session.patient_extracted.birth_date, {
        value: null, read_status: "verified", needs_review: false,
      });
    }
    const evaluation = await request("/api/v1/evaluate", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(session),
    });
    const total = extract.ms + evaluation.ms;
    measurements.push({ id, extract: extract.timing, evaluate: evaluation.timing, http_ms: total,
      target: total <= 30_000 ? "≤30s" : total <= 60_000 ? ">30s" : ">60s" });
    if (total > 60_000) process.exitCode = 1;
  } catch (error) {
    measurements.push({ id, error: error.message });
    process.exitCode = 1;
  }
}
console.table(measurements);
