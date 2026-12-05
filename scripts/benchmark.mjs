import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const jiti = createJiti(import.meta.url, {
  alias: { "@": resolve(repoRoot, "src") },
});

const {
  computeLatencyStats,
  formatBenchmarkMarkdown,
  parseServerTiming,
  runOfflineBenchmark,
  scoreLiveOcrSession,
} = await jiti.import(resolve(repoRoot, "src/server/benchmark.ts"));

const { confirmAllEntries, isRowInvalid, isValidCommaList } = await jiti.import(
  resolve(repoRoot, "src/lib/review.ts"),
);
const { DEMOS, demoSession } = await jiti.import(
  resolve(repoRoot, "src/mocks/sampleResponses.ts"),
);

function parseArgs(argv) {
  const opts = {
    live: false,
    json: false,
    md: false,
    base: process.env.BASE_URL ?? "http://127.0.0.1:3000",
    lang: process.env.LANGUAGE ?? "de",
    runs: 5,
    out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--live") opts.live = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--md") opts.md = true;
    else if (arg === "--base" && argv[i + 1]) opts.base = argv[++i];
    else if (arg === "--lang" && argv[i + 1]) opts.lang = argv[++i];
    else if (arg === "--runs" && argv[i + 1]) opts.runs = Number(argv[++i]) || 5;
    else if (arg === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log(`VaccTracker Benchmark Testbench

Usage:
  npm run benchmark                               Run all 5 offline deterministic & safety pillars
  npm run benchmark:live                          Run offline pillars + live HTTP / OCR benchmark
  node scripts/benchmark.mjs [options]

Options:
  --live                 Also benchmark live /api/v1/extract and /api/v1/evaluate on B1-B5
  --base <url>           Server base URL for --live (default: http://127.0.0.1:3000)
  --lang <de|fr|en|it>   Language for --live requests (default: de)
  --runs <N>             Deterministic timing iterations per booklet (default: 5)
  --md                   Print Markdown report (ready for slides / docs)
  --json                 Print raw JSON report
  --out <path>           Write report to a file (Markdown by default, or JSON with --json)`);
      process.exit(0);
    }
  }
  return opts;
}

async function httpJson(base, path, options = {}) {
  const start = performance.now();
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(45_000),
    ...options,
  });
  const data = await response.json();
  const ms = Math.round(performance.now() - start);
  const timing = parseServerTiming(response.headers.get("server-timing"));
  if (!response.ok) {
    throw new Error(`${path} HTTP ${response.status} (${ms} ms): ${data.error ?? "request_failed"}`);
  }
  return { data, ms, timing };
}

async function runLiveSuite(base, lang) {
  const healthRes = await httpJson(base, "/api/v1/health");
  const health = healthRes.data;
  if (!health.ocr_configured) {
    throw new Error(
      "Live OCR is not configured on the target server (configure VISION_OCR_API_URL and VISION_OCR_MODEL).",
    );
  }

  const bookletsDir = resolve(process.cwd(), "GSK_Data_Pack/03_Vaccination_booklets");
  const allFiles = (await readdir(bookletsDir)).sort();
  const measurements = [];

  for (const { id, canton } of DEMOS) {
    const pageFiles = allFiles.filter((file) => file.startsWith(`${id}_`));
    try {
      const form = new FormData();
      form.set("fictional_data_confirmed", "true");
      form.set("pharmacy_canton", canton);
      form.set("app_language", lang);
      for (const name of pageFiles) {
        const bytes = await readFile(resolve(bookletsDir, name));
        form.append("images", new Blob([bytes], { type: "image/jpeg" }), name);
      }

      const extract = await httpJson(base, "/api/v1/extract", { method: "POST", body: form });
      const extracted = extract.data;
      const ocrQuality = scoreLiveOcrSession(extracted, demoSession(id));

      // Simulate pharmacist confirming valid readings & ignoring illegible rows before evaluating
      const prepared = {
        ...extracted,
        patient_extracted: {
          ...extracted.patient_extracted,
          allergies: {
            ...extracted.patient_extracted.allergies,
            value: isValidCommaList(extracted.patient_extracted.allergies.value)
              ? extracted.patient_extracted.allergies.value
              : "Penicillin",
          },
        },
        vaccinations_extracted: extracted.vaccinations_extracted.map((row) =>
          isRowInvalid(row) ? { ...row, ignored: true } : row,
        ),
      };
      const reviewed = confirmAllEntries(prepared);
      reviewed.session_context.pharmacy_canton = reviewed.session_context.pharmacy_canton || canton;
      reviewed.vaccinations_extracted = reviewed.vaccinations_extracted.filter((row) => !row.ignored);

      const evaluation = await httpJson(base, "/api/v1/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewed),
      });

      const totalHttpMs = extract.ms + evaluation.ms;
      measurements.push({
        booklet: id,
        canton,
        pages: pageFiles.length,
        status: "ok",
        upload_preprocess_ms: extract.timing.upload_preprocess ?? null,
        ocr_ms: extract.timing.ocr ?? extract.ms,
        evaluation_ms: evaluation.timing.evaluation ?? evaluation.ms,
        total_http_ms: totalHttpMs,
        within_30s_target: totalHttpMs <= 30_000,
        within_60s_limit: totalHttpMs <= 60_000,
        ocr_quality: ocrQuality,
      });
    } catch (error) {
      measurements.push({
        booklet: id,
        canton,
        pages: pageFiles.length,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
        upload_preprocess_ms: null,
        ocr_ms: null,
        evaluation_ms: null,
        total_http_ms: 0,
        within_30s_target: false,
        within_60s_limit: false,
      });
    }
  }

  const okList = measurements.filter((m) => m.status === "ok");
  const totalTimes = okList.map((m) => m.total_http_ms);
  const ocrTimes = okList.map((m) => m.ocr_ms).filter((v) => typeof v === "number");
  const evalTimes = okList.map((m) => m.evaluation_ms).filter((v) => typeof v === "number");

  const sum = (fn) => okList.reduce((acc, m) => acc + fn(m.ocr_quality), 0);
  const totalExpected = sum((q) => q.expected_rows);
  const totalExtracted = sum((q) => q.extracted_rows);
  const totalMatched = sum((q) => q.matched_rows);
  const rowPrecision = totalExtracted > 0 ? totalMatched / totalExtracted : 0;
  const rowRecall = totalExpected > 0 ? totalMatched / totalExpected : 0;
  const rowF1 = rowPrecision + rowRecall > 0 ? (2 * rowPrecision * rowRecall) / (rowPrecision + rowRecall) : 0;
  const fullDateTot = sum((q) => q.full_date_total);
  const antTot = sum((q) => q.antigen_total);
  const safeTot = sum((q) => q.flagged_safety_total);
  const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

  return {
    base_url: base,
    language: lang,
    health: {
      ocr_configured: Boolean(health.ocr_configured),
      editorial_configured: Boolean(health.editorial_configured),
      evaluation_engine: String(health.evaluation_engine ?? "deterministic"),
    },
    booklets: measurements,
    latency_summary: {
      total_http: totalTimes.length ? computeLatencyStats(totalTimes) : null,
      ocr_only: ocrTimes.length ? computeLatencyStats(ocrTimes) : null,
      evaluation_only: evalTimes.length ? computeLatencyStats(evalTimes) : null,
      within_30s_count: okList.filter((m) => m.within_30s_target).length,
      within_60s_count: okList.filter((m) => m.within_60s_limit).length,
      total_booklets: measurements.length,
    },
    ocr_aggregate: {
      birth_date_matches: okList.filter((m) => m.ocr_quality?.birth_date_match).length,
      birth_date_total: okList.length,
      canton_matches: okList.filter((m) => m.ocr_quality?.canton_match).length,
      canton_total: okList.length,
      row_precision: Math.round(rowPrecision * 1000) / 10,
      row_recall: Math.round(rowRecall * 1000) / 10,
      row_f1: Math.round(rowF1 * 1000) / 10,
      full_date_accuracy: pct(sum((q) => q.full_date_exact_matches), fullDateTot),
      antigen_accuracy: pct(sum((q) => q.antigen_exact_matches), antTot),
      fail_closed_safety_recall: pct(sum((q) => q.flagged_safety_matches), safeTot),
    },
  };
}

const opts = parseArgs(process.argv.slice(2));
const report = runOfflineBenchmark({ runsPerBooklet: opts.runs });

if (opts.live) {
  report.live = await runLiveSuite(opts.base, opts.lang);
  if (report.live.booklets.some((b) => b.status !== "ok" || !b.within_60s_limit)) {
    report.overall_pass = false;
  }
}

const markdown = formatBenchmarkMarkdown(report);
const output = opts.json ? `${JSON.stringify(report, null, 2)}\n` : markdown;

if (opts.out) {
  await writeFile(resolve(process.cwd(), opts.out), output, "utf8");
  console.log(`Benchmark report written to ${opts.out}`);
} else if (opts.json || opts.md) {
  process.stdout.write(output);
} else {
  process.stdout.write(markdown);
}

if (!report.overall_pass) {
  process.exitCode = 1;
}
